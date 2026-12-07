import type { DecodedSave } from '../schemas/save';

export function supportedShopPurchases(save: Pick<DecodedSave, 'version' | 'demo' | 'shopPurchases'> | null) {
  return save && !save.demo && (save.version === 32 || save.version === 33) ? save.shopPurchases : null;
}
