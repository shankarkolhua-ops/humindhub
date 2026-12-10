import './globals.css';
import { AuthProvider } from '../lib/auth';
import Shell from '../components/Shell';

const SITE = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
export const metadata = {
  metadataBase: new URL(SITE),
  title: { default: 'HumindHub — Learn together. Share knowledge. Improve society.', template: '%s · HumindHub' },
  description: 'A student-first community to learn, share notes, publish stories, discuss ideas and protect the environment.',
  openGraph: { siteName: 'HumindHub', type: 'website' },
};
export const viewport = { width: 'device-width', initialScale: 1, themeColor: '#070b14' };

// Applies the saved theme before first paint (no flash). Static string, no user input.
const themeScript = `try{var t=localStorage.getItem('theme');document.documentElement.dataset.theme=t||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark')}catch(e){document.documentElement.dataset.theme='dark'}`;

export default function RootLayout({ children }) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: themeScript }} /></head>
      <body><AuthProvider><Shell>{children}</Shell></AuthProvider></body>
    </html>
  );
}
