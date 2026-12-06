# External API Services Layer

Per the OTMS architecture, all external API calls (OpenStreetMap Nominatim, SSLCommerz, Brevo, Sightengine, OCR.space, Digital Samba, Textbee) belong in this `src/services/` directory so controllers never call external services directly.
