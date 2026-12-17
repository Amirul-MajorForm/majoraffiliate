'use client';
export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="page"><div className="card empty"><p style={{ margin: '0 0 10px' }}>Something went wrong loading this page.</p><button className="btn" onClick={reset}>Try again</button></div></div>
  );
}
