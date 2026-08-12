export default {
  server: {
    // Proxy WebSocket upgrades to the game server during development.
    // The client always connects to /ws regardless of environment.
    proxy: {
      '/ws': {
        target: 'ws://localhost:8787',
        ws: true,
      },
    },
  },
}
