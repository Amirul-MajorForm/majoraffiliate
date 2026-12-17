import Link from 'next/link';
export default function NotFound() {
  return (
    <div className="page"><div className="card empty"><p style={{ margin: '0 0 10px' }}>That page or record does not exist. It may have been merged into another profile.</p><Link className="btn" href="/affiliates">Back to affiliates</Link></div></div>
  );
}
