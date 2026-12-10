import './globals.css';
import { AuthProvider } from '../lib/auth';
import Shell from '../components/Shell';

export const metadata = { title: 'HumindHub', description: 'Learn together. Share knowledge. Improve society.' };
export const viewport = { width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body><AuthProvider><Shell>{children}</Shell></AuthProvider></body>
    </html>
  );
}
