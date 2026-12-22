export function duration(seconds: number) {
  const minutes = Math.floor(seconds / 60),
    rest = seconds % 60;
  return [
    minutes && minutes + " minute" + (minutes === 1 ? "" : "s"),
    rest && rest + " second" + (rest === 1 ? "" : "s"),
  ]
    .filter(Boolean)
    .join(" ");
}
