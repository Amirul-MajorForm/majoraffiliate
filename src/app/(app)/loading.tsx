export default function Loading() {
  return (
    <div className="page" aria-busy="true" aria-label="Loading">
      <div className="sk" style={{ height: 52 }} />
      <div className="grid-cards">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="sk" style={{ height: 180, borderRadius: 12 }} />)}</div>
    </div>
  );
}
