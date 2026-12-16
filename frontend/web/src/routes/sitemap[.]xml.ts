import { createFileRoute } from '@tanstack/react-router'
import { django } from '@/server/django.server'

function escapeXml(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
}

export const Route = createFileRoute('/sitemap.xml')({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const base = process.env.SITE_URL ?? request.url
        const urls = [
          '/',
          '/search',
          '/search?on_sale=true',
          '/search?new=true',
        ]
        const client = django()
        let page = 1
        let pages = 1
        try {
          const { data: categories } = await client.GET('/api/categories/')
          if (!categories)
            return new Response('Catalog unavailable', { status: 503 })
          type Category = (typeof categories)[number]
          function addCategory(category: Category) {
            if (category.slug)
              urls.push(`/c/${encodeURIComponent(category.slug)}`)
            category.children.forEach(addCategory)
          }
          categories.forEach(addCategory)
          do {
            const { data } = await client.GET('/api/items/', {
              params: { query: { page, page_size: 48 } },
            })
            if (!data)
              return new Response('Catalog unavailable', { status: 503 })
            for (const item of data.results) {
              if (item.slug)
                urls.push(`/products/${encodeURIComponent(item.slug)}`)
            }
            pages = data.total_pages
            page++
          } while (page <= pages)
        } catch {
          return new Response('Catalog unavailable', { status: 503 })
        }

        const entries = urls.map(
          (path) =>
            `<url><loc>${escapeXml(new URL(path, base).href)}</loc></url>`,
        )
        return new Response(
          `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${entries.join('')}</urlset>\n`,
          {
            headers: {
              'Content-Type': 'application/xml; charset=utf-8',
              'Cache-Control': 'public, max-age=3600',
            },
          },
        )
      },
    },
  },
})
