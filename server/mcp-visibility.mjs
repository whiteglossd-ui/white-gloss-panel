// External export is stricter than retained-original access in the operator UI.
// Restrictions propagate only through explicit customer/order links, never names or email guesses.
const restricted=alias=>"COALESCE(json_extract("+alias+".data,'$.recordsRestriction.status'),'') IN ('blocked','anonymized')";
export const customerVisible=`c.synthetic=0 AND NOT (${restricted('c')}) AND NOT EXISTS(SELECT 1 FROM customer_orders l JOIN orders hidden ON hidden.id=l.order_id WHERE l.customer_id=c.id AND ${restricted('hidden')})`;
export const visible=`o.synthetic=0 AND json_extract(o.data,'$.trash.deletedAt') IS NULL AND NOT (${restricted('o')}) AND NOT EXISTS(SELECT 1 FROM customer_orders own JOIN customers c ON c.id=own.customer_id WHERE own.order_id=o.id AND NOT (${customerVisible}))`;
