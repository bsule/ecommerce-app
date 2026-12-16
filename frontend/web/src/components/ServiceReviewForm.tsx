import { useMutation } from '@tanstack/react-query'
import { useRouter } from '@tanstack/react-router'
import { removeServiceReview, saveServiceReview } from '@/lib/service-reviews'
import type { components } from '@/lib/api/schema.gen'

export function ServiceReviewForm({
  booking,
}: {
  booking: components['schemas']['BookingSummary']
}) {
  const router = useRouter()
  const save = useMutation({
    mutationFn: saveServiceReview,
    onSuccess: () => router.invalidate(),
  })
  const remove = useMutation({
    mutationFn: removeServiceReview,
    onSuccess: () => router.invalidate(),
  })
  const busy = save.isPending || remove.isPending
  return (
    <details className="market-listing-editor">
      <summary>
        {booking.review ? 'Edit your review' : 'Review provider'}
      </summary>
      <form
        className="market-book-panel"
        onSubmit={(event) => {
          event.preventDefault()
          const fields = new FormData(event.currentTarget)
          save.mutate({
            data: {
              id: booking.id,
              rating: Number(fields.get('rating')),
              comment: String(fields.get('comment')),
            },
          })
        }}
      >
        <label>
          Rating
          <select
            name="rating"
            required
            defaultValue={booking.review?.rating ?? ''}
          >
            <option value="" disabled>
              Choose a rating
            </option>
            {[5, 4, 3, 2, 1].map((rating) => (
              <option key={rating} value={rating}>
                {rating} / 5
              </option>
            ))}
          </select>
        </label>
        <label>
          Comment
          <textarea
            name="comment"
            maxLength={1500}
            defaultValue={booking.review?.comment}
          />
        </label>
        <div className="market-actions">
          <button className="market-button" disabled={busy}>
            Save review
          </button>
          {booking.review && (
            <button
              type="button"
              disabled={busy}
              onClick={() => remove.mutate({ data: booking.id })}
            >
              Remove review
            </button>
          )}
        </div>
        {(save.isError || remove.isError) && (
          <p role="alert">Couldn’t update your review. Try again.</p>
        )}
        {save.isSuccess && <p role="status">Review saved.</p>}
      </form>
    </details>
  )
}
