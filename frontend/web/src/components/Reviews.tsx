import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { getSession } from '@/lib/commerce'
import {
  addReview,
  deleteReview,
  reviewsQuery,
  type ReviewsSearch,
} from '@/lib/reviews'

export function Reviews({
  slug,
  search,
}: {
  slug: string
  search: ReviewsSearch
}) {
  const { data } = useSuspenseQuery(reviewsQuery(slug, search))
  const session = useQuery({
    queryKey: ['session'],
    queryFn: () => getSession(),
  })
  const client = useQueryClient()
  const refresh = async (result: { ok: boolean; status: number }) => {
    if (result.ok)
      await Promise.all([
        client.invalidateQueries({ queryKey: ['reviews', slug] }),
        client.invalidateQueries({ queryKey: ['product', slug] }),
      ])
  }
  const submit = useMutation({
    mutationFn: (form: FormData) =>
      addReview({
        data: {
          slug,
          rating: Number(form.get('rating')),
          title: String(form.get('title')),
          body: String(form.get('body')),
        },
      }),
    onSuccess: refresh,
  })
  const remove = useMutation({
    mutationFn: (id: number) => deleteReview({ data: id }),
    onSuccess: refresh,
  })
  return (
    <section className="collection" id="reviews">
      <h2>Reviews</h2>
      <p>
        {data.summary.rating_avg} out of 5 · {data.summary.review_count} reviews
      </p>
      {data.summary.review_count > 1 && (
        <nav className="pages" aria-label="Sort reviews">
          {(['newest', 'highest', 'lowest'] as const).map((sort) => (
            <Link
              key={sort}
              to="/products/$slug"
              params={{ slug }}
              search={{ reviewsSort: sort === 'newest' ? undefined : sort }}
              resetScroll={false}
              aria-current={
                (search.reviewsSort ?? 'newest') === sort ? 'true' : undefined
              }
            >
              {sort === 'newest'
                ? 'Newest'
                : sort === 'highest'
                  ? 'Highest rated'
                  : 'Lowest rated'}
            </Link>
          ))}
        </nav>
      )}
      {data.reviews.results.map((review) => (
        <article className="cart-line" key={review.id}>
          <div>
            <h3>{review.title}</h3>
            <p>
              {review.author.display_name} · {review.rating} out of 5
            </p>
            {review.verified_purchase && <p>Verified purchase</p>}
            <p>{review.body}</p>
          </div>
          {review.is_mine && (
            <button
              type="button"
              disabled={remove.isPending}
              onClick={() => remove.mutate(review.id)}
            >
              Delete review
            </button>
          )}
        </article>
      ))}
      {data.reviews.total_pages > 1 && (
        <nav className="pages" aria-label="Review pages">
          {Array.from(
            { length: data.reviews.total_pages },
            (_, index) => index + 1,
          ).map((page) => (
            <Link
              key={page}
              to="/products/$slug"
              params={{ slug }}
              search={{ ...search, reviewsPage: page === 1 ? undefined : page }}
              resetScroll={false}
              aria-current={data.reviews.page === page ? 'page' : undefined}
            >
              {page}
            </Link>
          ))}
        </nav>
      )}
      {session.data &&
        !data.reviews.results.some((review) => review.is_mine) && (
          <form
            className="stack-form"
            onSubmit={(event) => {
              event.preventDefault()
              submit.mutate(new FormData(event.currentTarget))
            }}
          >
            <h3>Write a review</h3>
            <label>
              Rating
              <select required name="rating" defaultValue="5">
                {[5, 4, 3, 2, 1].map((rating) => (
                  <option key={rating} value={rating}>
                    {rating}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Title
              <input required name="title" maxLength={120} />
            </label>
            <label>
              Review
              <textarea required name="body" maxLength={4000} rows={4} />
            </label>
            <button
              type="submit"
              className="button"
              disabled={submit.isPending}
            >
              Post review
            </button>
            {submit.data && !submit.data.ok && (
              <p role="alert">
                {submit.data.status === 409
                  ? 'You have already reviewed this product.'
                  : 'Unable to post your review.'}
              </p>
            )}
          </form>
        )}
      {session.isSuccess && !session.data && (
        <Link to="/login">Sign in to write a review</Link>
      )}
    </section>
  )
}
