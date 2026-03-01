import { AuthProvider } from '@/providers/auth-provider';
import { Header } from '@/components/layout/header';
import styles from './layout.module.css';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthProvider>
      <div className={styles.wrapper}>
        <Header />
        <main className={styles.main}>{children}</main>
      </div>
    </AuthProvider>
  );
}
