/** Where the cafe server is (the page's own host on port 3001 unless NEXT_PUBLIC_SOCKET_URL says otherwise). */
export function socketUrl(): string {
  return process.env.NEXT_PUBLIC_SOCKET_URL || `http://${typeof location === "undefined" ? "localhost" : location.hostname}:3001`;
}
