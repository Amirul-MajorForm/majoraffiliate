import { NextResponse, type NextRequest } from 'next/server';

const PUBLIC = ['/login', '/set-password', '/c', '/f']; // /c/<token>: a client's read-only view. /f/<token>: a sign-up form anyone can fill in

/**
 * First line of defence: page requests without a session cookie go to /login (only when REQUIRE_LOGIN=true).
 * Every page and API route still validates the session against the database.
 */
export function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  if (pathname.startsWith('/api/')) return NextResponse.next();
  if (process.env.REQUIRE_LOGIN !== 'true') return NextResponse.next(); // login is switched off
  if (PUBLIC.some((p) => pathname === p || pathname.startsWith(p + '/'))) return NextResponse.next();
  if (!req.cookies.get('mf_session')?.value) {
    const url = req.nextUrl.clone();
    url.pathname = '/login';
    url.search = pathname === '/' ? '' : `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|icon.svg).*)'],
};
