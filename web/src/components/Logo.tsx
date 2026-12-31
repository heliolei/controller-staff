// The board mark (assets/logo.svg), inline so its lower half takes the text colour.
export default function Logo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" aria-hidden className={className}>
      <path fill="#d97757" d="M12 8H20V22H26V8H46A10 10 0 0 1 55.17 14H49A5 5 0 1 0 49 22H55.17A10 10 0 0 1 46 28H12A4 4 0 0 1 8 24V12A4 4 0 0 1 12 8Z" />
      <path fill="currentColor" d="M14 34a6 6 0 0 1 6 6v10a6 6 0 0 1-12 0v-10a6 6 0 0 1 6-6zM32 34a6 6 0 0 1 6 6v10a6 6 0 0 1-12 0v-10a6 6 0 0 1 6-6zM50 34a6 6 0 0 1 6 6v10a6 6 0 0 1-12 0v-10a6 6 0 0 1 6-6z" />
    </svg>
  )
}
