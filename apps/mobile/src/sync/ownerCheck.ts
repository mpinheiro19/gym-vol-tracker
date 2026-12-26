/**
 * Whose data are on the device (D6 of slice 004). The local data are kept with the id of the user
 * who created them, and pushed only for that user.
 * - claim: nobody owns them yet, or there is nothing local: record this user and go on;
 * - match: same user: go on;
 * - foreign: another user's sets are on the device: do not push, pull or mix them.
 */
export type OwnerVerdict = 'claim' | 'match' | 'foreign';

export function ownerVerdict(
  storedOwner: string | null,
  userId: string,
  hasLocalData: boolean,
): OwnerVerdict {
  if (storedOwner === userId) return 'match';
  if (storedOwner === null || !hasLocalData) return 'claim';
  return 'foreign';
}
