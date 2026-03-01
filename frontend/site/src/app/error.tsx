'use client';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', minHeight: '50vh', gap: '1rem' }}>
      <h2>Что-то пошло не так</h2>
      <button
        onClick={() => reset()}
        style={{ padding: '0.5rem 1rem', border: '1px solid rgba(255,255,255,0.2)', borderRadius: '0.5rem', background: 'transparent', color: 'inherit', cursor: 'pointer' }}
      >
        Попробовать снова
      </button>
    </div>
  );
}
