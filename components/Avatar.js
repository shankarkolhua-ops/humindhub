export default function Avatar({ p, size = 32 }) {
  const n = (p?.name || p?.username || '?')[0].toUpperCase();
  return p?.avatar_url
    ? <img className="av" src={p.avatar_url} alt="" width={size} height={size} />
    : <span className="av" style={{ width: size, height: size, fontSize: size / 2 }}>{n}</span>;
}
