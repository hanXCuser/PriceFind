// import { describe, expect, it } from 'vitest';
// import { parseProductsFromOcrText } from '../ocr-heuristics';
// describe('parseProductsFromOcrText', () => {
// 	it('extracts product name and sale price', () => {
// 		const text = [
// 			'Super U',
// 			'Fresh Milk 1L Rs 59.90',
// 			'Valid 01 March 2026 - 07 March 2026',
// 		].join('\n');
// 		const products = parseProductsFromOcrText(text);
// 		expect(products.length).toBe(1);
// 		expect(products[0].name).toContain('Fresh Milk');
// 		expect(products[0].salePrice).toBeCloseTo(59.9, 2);
// 	});
// 	it('handles multiple prices on the same line', () => {
// 		const text = [
// 			'Cheddar Cheese Rs 89.00 109.00',
// 			'Another line without product',
// 		].join('\n');
// 		const products = parseProductsFromOcrText(text);
// 		expect(products.length).toBe(1);
// 		expect(products[0].salePrice).toBeCloseTo(109, 2);
// 		expect(products[0].originalPrice).toBeCloseTo(89, 2);
// 		expect(products[0].discount).toBeUndefined();
// 	});
// 	it('uses next-line price as original and percentage as discount', () => {
// 		const text = [
// 			'Butter 250g Rs 79.00',
// 			'Rs 99.00 20%',
// 		].join('\n');
// 		const products = parseProductsFromOcrText(text);
// 		expect(products.length).toBe(1);
// 		expect(products[0].salePrice).toBeCloseTo(79, 2);
// 		expect(products[0].originalPrice).toBeCloseTo(99, 2);
// 		expect(products[0].discount).toBe(20);
// 	});
// 	it('skips lines without product-like text', () => {
// 		const text = [
// 			'Rs 10',
// 			'2026-03-04',
// 			'Valid 01 March 2026 - 07 March 2026',
// 		].join('\n');
// 		const products = parseProductsFromOcrText(text);
// 		expect(products.length).toBe(0);
// 	});
// });
//# sourceMappingURL=ocr-heuristics.test.js.map