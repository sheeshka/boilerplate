import Link from 'next/link';
import { Phone, Mail } from 'lucide-react';
import { BRAND } from '@/app/constants/brand';
import styles from './Header.module.css';

export function Header() {
  return (
    <header className={styles.header}>
      <div className={styles.container}>
        <Link href="/" className={styles.logo}>
          {BRAND.name}
        </Link>

        <div className={styles.contacts}>
          <a href={BRAND.phoneHref} className={styles.contactLink}>
            <Phone className={styles.contactIcon} />
            <span className={styles.contactText}>{BRAND.phone}</span>
          </a>
          <a href={BRAND.emailHref} className={styles.contactLink}>
            <Mail className={styles.contactIcon} />
            <span className={styles.contactText}>{BRAND.email}</span>
          </a>
        </div>
      </div>
    </header>
  );
}
