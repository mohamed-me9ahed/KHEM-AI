import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

function autoShutdownOnBrowserClose(): Plugin {
  return {
    name: 'auto-shutdown-on-browser-close',
    configureServer(server) {
      if (process.env.AUTO_SHUTDOWN !== 'true') return

      let hasConnected = false
      let shutdownTimer: ReturnType<typeof setTimeout> | null = null

      const checkClients = () => {
        const count = server.ws.clients.size
        if (count > 0) {
          hasConnected = true
          if (shutdownTimer) {
            clearTimeout(shutdownTimer)
            shutdownTimer = null
          }
        } else if (hasConnected && !shutdownTimer) {
          // Wait 3 seconds before shutting down so page refreshes (F5) don't kill the app
          shutdownTimer = setTimeout(() => {
            if (server.ws.clients.size === 0) {
              console.log('\n[KHEM] Browser tab closed. Shutting down application automatically...')
              setTimeout(() => process.exit(0), 300)
              server.close().finally(() => process.exit(0))
            }
          }, 3000)
        }
      }

      const interval = setInterval(checkClients, 1000)
      server.httpServer?.on('close', () => clearInterval(interval))
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), autoShutdownOnBrowserClose()],
})
