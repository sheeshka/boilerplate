import { Phone, Mail, MapPin } from 'lucide-react';
import { BRAND } from '@/app/constants/brand';
import styles from './Footer.module.css';

export function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.container}>
        <div className={styles.contacts}>
          <a href={BRAND.phoneHref} className={styles.contactLink}>
            <Phone className={styles.icon} />
            {BRAND.phone}
          </a>
          <a href={BRAND.emailHref} className={styles.contactLink}>
            <Mail className={styles.icon} />
            {BRAND.email}
          </a>
          <span className={styles.city}>
            <MapPin className={styles.icon} />
            {BRAND.city}
          </span>
        </div>

        <p className={styles.copy}>
          &copy; {BRAND.year} {BRAND.name}. Все права защищены.
        </p>
      </div>
    </footer>
  );
}
