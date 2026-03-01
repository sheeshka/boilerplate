'use client';

import { useAuth } from '@/providers/auth-provider';
import styles from './header.module.css';

const ROLE_LABELS: Record<string, string> = {
  admin: 'Администратор',
  supplier: 'Поставщик',
};

export function Header() {
  const { user, logout } = useAuth();

  if (!user) return null;

  const roleLabel = user.roles
    .map((r) => ROLE_LABELS[r] ?? r)
    .join(', ');

  return (
    <header className={styles.header}>
      <span className={styles.logo}>MyApp</span>
      <div className={styles.userBlock}>
        <span className={styles.userName}>{user.full_name}</span>
        <span className={styles.userRole}>{roleLabel}</span>
        <button onClick={logout} className={styles.logoutButton}>
          Выйти
        </button>
      </div>
    </header>
  );
}
