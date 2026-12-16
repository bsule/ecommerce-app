import { useRef, useState } from 'react'
import type { components } from '@/lib/api/schema.gen'

export function ProductGallery({
  item,
}: {
  item: components['schemas']['ItemDetail']
}) {
  const [position, setPosition] = useState(0)
  const zoom = useRef<HTMLDialogElement>(null)
  const images = item.images
  const image = images[position] ?? images[0]
  return (
    <div>
      <div
        className="detail-image"
        style={{ viewTransitionName: `product-${item.id}` }}
      >
        {image && (
          <button
            type="button"
            aria-label="Zoom product image"
            onClick={() => zoom.current?.showModal()}
          >
            <img
              src={image.url}
              alt={image.alt || item.name}
              width={720}
              height={720}
              fetchPriority="high"
            />
          </button>
        )}
      </div>
      {images.length > 1 && (
        <div
          className="thumbnails"
          role="group"
          aria-label="Product images"
          onKeyDown={(event) => {
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
              event.preventDefault()
              const offset = event.key === 'ArrowLeft' ? -1 : 1
              setPosition(
                (current) => (current + offset + images.length) % images.length,
              )
            }
          }}
        >
          {images.map((candidate, index) => (
            <button
              type="button"
              key={`${candidate.url}-${index}`}
              aria-label={`Show image ${index + 1}`}
              aria-pressed={index === position}
              onClick={() => setPosition(index)}
            >
              <img
                src={candidate.url}
                alt=""
                width={64}
                height={64}
                loading="lazy"
              />
            </button>
          ))}
        </div>
      )}
      <dialog
        ref={zoom}
        className="quick-dialog"
        aria-label={`Zoomed image of ${item.name}`}
      >
        <div className="dialog-inner">
          <button
            type="button"
            className="dialog-close"
            aria-label="Close zoomed image"
            onClick={() => zoom.current?.close()}
          >
            ×
          </button>
          {image && (
            <img
              className="zoom-image"
              src={image.url}
              alt={image.alt || item.name}
              loading="lazy"
            />
          )}
        </div>
      </dialog>
    </div>
  )
}
