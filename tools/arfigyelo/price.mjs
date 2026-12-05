#!/usr/bin/env node
// Prints a product's current shelf price at given stores from the GVH
// Árfigyelő public JSON API. Standalone; not used by the app.
// Usage: node tools/arfigyelo/price.mjs [barcode] [storeId,storeId]
const product = process.argv[2] ?? "5999130600769";
const stores = process.argv[3] ?? "tesco-4067,aldi-J064";
const url = `https://arfigyelo.gvh.hu/api/product/${encodeURIComponent(product)}/shop/${stores
	.split(",")
	.map(encodeURIComponent)
	.join(",")}`;

const res = await fetch(url, { headers: { accept: "application/json" } });
if (!res.ok) {
	console.error(`${res.status} ${res.statusText} for ${url}`);
	process.exit(1);
}
const { shops = [] } = await res.json();
for (const store of stores.split(",")) {
	const shop = shops.find((s) => s.shopUuid === store);
	const prices = shop?.prices ?? [];
	if (!prices.length) {
		console.log(`${store}: no price listed`);
		continue;
	}
	for (const p of prices)
		console.log(
			`${store}: ${p.amount} Ft (${p.type.toLowerCase()}, ${p.unitAmount} Ft per unit)`,
		);
}
