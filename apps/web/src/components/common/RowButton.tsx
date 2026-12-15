/**
 * A button over a `relative` row, so the row is one click target while its links stay real
 * controls (raised with `relative z-10`). z-1 keeps it above the row's thumbnails and avatars.
 */
export const RowButton = ({ label, onClick }: { label: string; onClick: () => void }) => (
    <button type="button" aria-label={label} onClick={onClick} className="absolute inset-0 z-1 cursor-pointer rounded-[inherit]" />
)
