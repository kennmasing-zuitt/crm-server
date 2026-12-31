import helmet from 'helmet';

/**
 * helmet with its defaults. Plain HTTP (COOKIE_SECURE=false, e.g. a tailnet run without TLS)
 * must not tell the browser to upgrade every request to HTTPS or pin HSTS: there is no TLS
 * listener.
 */
export function securityHeaders(https: boolean) {
  if (https) return helmet();
  return helmet({
    strictTransportSecurity: false,
    contentSecurityPolicy: { directives: { upgradeInsecureRequests: null } },
  });
}
