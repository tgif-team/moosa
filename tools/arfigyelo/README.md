# Árfigyelő price lookup

`node tools/arfigyelo/price.mjs 5999130600769 tesco-4067,aldi-J064` prints a product's current price at the given stores (Tesco Kálvin tér, Aldi Vámház krt.), from arfigyelo.gvh.hu.
It uses `/api/product/{barcode}/shop/{storeIds}`, an undocumented public API with no login; it may change without notice.
No reuse licence was found for this data: ask GVH before using it in the product.
Not wired into the app; Node 18+ only, no dependencies.
