'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { login, getMe, tryRestoreSession, hasAdminAccess } from '@/lib/auth';
import { ApiError } from '@/lib/api';
import styles from './page.module.css';

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    const detail = (error.data as { detail?: unknown })?.detail;

    if (error.status === 401) return 'Неверный email или пароль';
    if (error.status === 403) return 'Аккаунт деактивирован';

    if (error.status === 422 && Array.isArray(detail)) {
      return detail.map((e: { msg?: string }) => e.msg).join(', ');
    }
  }
  return 'Произошла ошибка. Попробуйте позже';
}

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    tryRestoreSession()
      .then((user) => {
        if (user) {
          router.replace('/dashboard');
        } else {
          setChecking(false);
        }
      });
  }, [router]);

  if (checking) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      await login(email, password);
      const user = await getMe();

      if (!hasAdminAccess(user)) {
        setError('Нет доступа');
        setLoading(false);
        return;
      }

      router.push('/dashboard');
    } catch (err) {
      setError(getErrorMessage(err));
      setLoading(false);
    }
  }

  return (
    <div className={styles.card}>
      <h1 className={styles.title}>Вход</h1>

      <form onSubmit={handleSubmit} className={styles.form}>
        <label className={styles.label}>
          Email
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className={styles.input}
            required
            autoComplete="email"
          />
        </label>

        <label className={styles.label}>
          Пароль
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className={styles.input}
            required
            minLength={8}
            maxLength={128}
            autoComplete="current-password"
          />
        </label>

        {error && <p className={styles.error}>{error}</p>}

        <button type="submit" className={styles.button} disabled={loading}>
          {loading ? 'Вход...' : 'Войти'}
        </button>
      </form>
    </div>
  );
}
