import Link from 'next/link';

export default function NotFound() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '50vh', gap: '1rem' }}>
      <h2 style={{ fontSize: '1.5rem', fontWeight: 700 }}>404</h2>
      <p>Страница не найдена</p>
      <Link
        href="/"
        style={{ padding: '0.5rem 1rem', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '0.5rem' }}
      >
        На главную
      </Link>
    </div>
  );
}
