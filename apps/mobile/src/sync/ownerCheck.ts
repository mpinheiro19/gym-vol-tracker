/**
 * Whose data are on the device (D6, plan P8). The local data are kept with the id of the user
 * who created them, and pushed only for that user.
 * - claim: nobody owns them yet, or there is nothing local: record this user and go on;
 * - match: same user: go on;
 * - foreign: another user's sets are on the device: do not push, pull or mix them.
 */
export type OwnerVerdict = 'claim' | 'match' | 'foreign';

export function ownerVerdict(
  storedOwner: string | null,
  userId: number,
  hasLocalData: boolean,
): OwnerVerdict {
  if (storedOwner === String(userId)) return 'match';
  if (storedOwner === null || !hasLocalData) return 'claim';
  return 'foreign';
}
