// Profile pages are open to read, but many members are students: keep them out of search-engine results.
export const metadata = { robots: { index: false, follow: true } };

export default function ProfileLayout({ children }) {
  return children;
}
