// A course's stored ratingAvg rounded to one decimal, as the UI shows ratings.
export function roundRating(ratingAvg) {
  const value = Number(ratingAvg)
  return Number.isFinite(value) ? Math.round(value * 10) / 10 : 0
}

export default function GetAvgRating(ratingArr) {
  if (ratingArr?.length === 0) return 0
  const totalReviewCount = ratingArr?.reduce((acc, curr) => {
    acc += curr.rating
    return acc
  }, 0)

  const multiplier = Math.pow(10, 1)
  const avgReviewCount =
    Math.round((totalReviewCount / ratingArr?.length) * multiplier) / multiplier

  return avgReviewCount
}
