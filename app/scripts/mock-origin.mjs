/**
 * @param {{ address(): import('node:net').AddressInfo | string | null, once(event: 'listening', listener: () => void): unknown }} server
 * @param {'http' | 'https'} protocol
 */
export function setMockOriginOnListen(server, protocol = 'http') {
  server.once('listening', () => {
    const listener = server.address();
    if (!listener || typeof listener === 'string') return;
    const { address, family, port } = listener;
    // A wildcard bind can be reached locally through the corresponding loopback address.
    const host =
      family === 'IPv6'
        ? `[${address === '::' ? '::1' : address}]`
        : address === '0.0.0.0'
          ? '127.0.0.1'
          : address;
    process.env.MOCK_API_ORIGIN = `${protocol}://${host}:${port}`;
  });
}
