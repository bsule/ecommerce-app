import { useLoaderData } from '@tanstack/react-router'

export function BreadcrumbData({
  entries,
}: {
  entries: Array<{ name: string; path: string }>
}) {
  const { origin } = useLoaderData({ from: '__root__' })
  const data = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: entries.map(({ name, path }, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name,
      item: new URL(path, origin).href,
    })),
  }
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{
        __html: JSON.stringify(data).replaceAll('<', '\\u003c'),
      }}
    />
  )
}
