# Crafted Caffeine links page

The customer links page behind the Crafted Caffeine QR code: order ahead, leave a review, social links, the "Pin where you're from" map, and shop photos.

- `index.html` is the whole page. Photos are in `img/`.
- Pins are stored in the Supabase project "Crafted Caffeine Links". The key in the page is the public one; it can only add a pin or read the map.
- To remove the map, delete from `PIN MAP START` to `PIN MAP END` in `index.html`, and the two lines marked `PIN MAP` in the head.
