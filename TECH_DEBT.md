# Технический долг

Задачи, выявленные при code review, которые осознанно отложены. Каждая описана с контекстом, причиной откладывания и условием, при котором стоит вернуться.

## Backend

### 1. DUMMY_HASH вычисляется при импорте модуля

**Файл:** `backend/app/core/security.py:12`

**Проблема:** `pwd_context.hash("dummy-constant-time")` выполняется синхронно на уровне модуля при первом импорте. bcrypt с work factor 12 занимает ~200-400 мс. Это блокирует event loop при старте воркера.

**Текущее поведение:** хэш вычисляется один раз при старте процесса. Для одного воркера — однократная задержка ~300 мс на startup.

**Почему отложено:** startup-only overhead, не hot-path. В production с несколькими воркерами (gunicorn/uvicorn) каждый воркер блокируется один раз — допустимо.

**Когда вернуться:**
- Если время холодного старта станет критичным (serverless, частые рестарты)
- Если добавятся другие синхронные операции на startup и суммарная задержка станет заметной

**Варианты решения:**
```python
# Вариант 1 — захардкодить готовый bcrypt-хэш (предпочтительный):
DUMMY_HASH = "$2b$12$LJ3m4ys3Lk0TdcGNfxNiGOG...."  # заранее вычисленный хэш

# Вариант 2 — ленивое вычисление:
_DUMMY_HASH: str | None = None

def _get_dummy_hash() -> str:
    global _DUMMY_HASH
    if _DUMMY_HASH is None:
        _DUMMY_HASH = pwd_context.hash("dummy-constant-time")
    return _DUMMY_HASH
```

---

### 2. lru_cache для JWT-ключей без механизма инвалидации

**Файл:** `backend/app/core/security.py:23-31`

**Проблема:** `_get_private_key()` и `_get_public_key()` кэшированы через `@lru_cache(maxsize=1)`. Кэш живёт на весь процесс без TTL. При ротации ключей (замена файлов без рестарта) сервис продолжит использовать старые ключи.

**Почему отложено:** ротация ключей не планируется в ближайших версиях. При деплое сервис перезапускается → кэш сбрасывается.

**Когда вернуться:**
- Если появится требование ротации ключей без рестарта (zero-downtime key rotation)
- Если сервис перейдёт на длительные процессы без перезапусков

**Вариант решения:**
```python
def invalidate_key_cache() -> None:
    _get_private_key.cache_clear()
    _get_public_key.cache_clear()
```

---

### 3. `__init_subclass__` не поддерживает промежуточные абстрактные классы

**Файл:** `backend/app/utils/repository.py:34-37`

**Проблема:** проверка `cls.model is None` в `__init_subclass__` срабатывает и для промежуточных абстрактных наследников. Если в будущем появится `TimestampedRepository(SQLAlchemyRepository)` с общей логикой (без собственной модели), он упадёт с `TypeError` при определении класса.

**Почему отложено:** промежуточных абстрактных репозиториев нет, все наследники определяют `model`.

**Когда вернуться:**
- При первой необходимости создать общий базовый репозиторий с shared-логикой

**Вариант решения:**
```python
def __init_subclass__(cls, abstract: bool = False, **kwargs):
    super().__init_subclass__(**kwargs)
    if not abstract and cls.model is None:
        raise TypeError(f"{cls.__name__} must define 'model' attribute")

# Использование:
class TimestampedRepository(SQLAlchemyRepository, abstract=True):
    ...
```

---

### 4. onupdate в TimestampMixin не работает с Core-level UPDATE

**Файл:** `backend/app/core/database.py:26-28`

**Проблема:** `onupdate=func.timezone('utc', func.now())` — Python-side hook SQLAlchemy, который срабатывает только при ORM flush (`session.flush()`). При Core-level `execute(update(...).values(...))` поле `updated_at` не обновится автоматически.

**Текущее поведение:** все UPDATE-операции в проекте выполняются через ORM (setattr + flush в `SQLAlchemyRepository.update`) — `onupdate` работает корректно.

**Почему отложено:** нет Core-level UPDATE в кодбазе.

**Когда вернуться:**
- При добавлении первого Core-level UPDATE (bulk update, raw SQL)
- При написании кастомного метода репозитория с `execute(update(...))`

**Вариант решения:** в Core-level UPDATE явно включать `updated_at`:
```python
stmt = update(Model).where(...).values(
    ...,
    updated_at=func.timezone('utc', func.now()),
)
```

---

## Frontend

### 5. Multi-tab refresh token race condition

**Файл:** `frontend/admin/src/lib/api.ts:54`

**Проблема:** `refreshPromise` — module-level singleton, который защищает от параллельных refresh-запросов в рамках одной вкладки. Но если открыто несколько вкладок, каждая имеет свой `refreshPromise` и независимо вызывает `/auth/refresh`. Race condition: обе вкладки получают новые токены, первая перезаписывает refresh token в localStorage, вторая может потерять актуальный refresh token.

**Почему отложено:** для MVP и boilerplate это допустимый компромисс. Проблема проявляется только при одновременном истечении access token в нескольких вкладках.

**Когда вернуться:**
- При переходе к production с активным многовкладочным использованием
- При добавлении realtime-функций (WebSocket)

**Варианты решения:**
- `BroadcastChannel` API для синхронизации refresh между вкладками
- `storage` event listener на `localStorage` для уведомления о смене токена
- Хранение refresh token в httpOnly cookie (серверная сторона управляет ротацией)
