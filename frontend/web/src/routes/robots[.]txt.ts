import { createFileRoute } from '@tanstack/react-router'

export const Route = createFileRoute('/robots.txt')({
  server: {
    handlers: {
      GET: ({ request }) => {
        const sitemap = new URL(
          '/sitemap.xml',
          process.env.SITE_URL ?? request.url,
        )
        return new Response(
          `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /account\nDisallow: /admin\nDisallow: /order\nDisallow: /confirmation\nDisallow: /payment\nDisallow: /checkout\nDisallow: /cart\nDisallow: /wishlist\nDisallow: /compare\nSitemap: ${sitemap.href}\n`,
          {
            headers: { 'Content-Type': 'text/plain; charset=utf-8' },
          },
        )
      },
    },
  },
})
