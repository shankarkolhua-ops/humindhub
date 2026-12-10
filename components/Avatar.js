import { mediaUrl } from '../lib/urls';

export default function Avatar({ p, size = 32 }) {
  const n = (p?.name || p?.username || '?')[0].toUpperCase();
  const src = mediaUrl(p?.avatar_url);
  return src
    ? <img className="av" src={src} alt="" width={size} height={size} />
    : <span className="av" style={{ width: size, height: size, fontSize: size / 2 }}>{n}</span>;
}
