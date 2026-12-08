import { MessageRowSkeleton } from '@components/features/dm-channel/DirectMessagePageSkeleton'

/** Virtuoso footer for a paged result list: one placeholder row while the next page loads. */
export const NextPageFooter = ({ context }: { context?: { loadingMore: boolean } }) =>
    context?.loadingMore ? (
        <div className="px-3 pb-4" aria-hidden="true">
            <MessageRowSkeleton index={0} leftRight={false} />
        </div>
    ) : null
