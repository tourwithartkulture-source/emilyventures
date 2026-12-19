# Emilyventures — USD travel booking platform

Node.js booking MVP with customer accounts, trip catalogue, booking records, Paystack hosted checkout, payment verification/webhook handling, and an administrator dashboard.

## USD payments

Emilyventures is configured for USD only. Amounts are stored in cents (USD 1,499.00 = 149900). The backend initializes Paystack transactions in USD and verifies transaction status, amount and currency before marking a booking paid.

Paystack lists USD as supported in Nigeria. A Nigeria-based business must complete Paystack activation and enable international payments as applicable. Paystack states USD payouts to Nigerian businesses require a Zenith Bank USD domiciliary account. Confirm eligibility and settlement arrangements in your own Paystack dashboard before launch.
- Supported currencies: https://paystack.com/docs/v2/api/supported-currencies
- International payments and USD settlement: https://support.paystack.com/en/articles/2130690

## Deploy on Render

1. Create a GitHub repository and upload the contents of this folder (not the ZIP wrapper).
2. In Render choose **New + → Blueprint**, connect that repository, and let Render read `render.yaml`. It creates a Node web service and a persistent disk mounted at `/var/data` for SQLite.
3. Supply these secret/configuration values when prompted: `BASE_URL` (your actual HTTPS Render URL), `ADMIN_EMAIL`, `ADMIN_PASSWORD` (unique strong password), `PAYSTACK_PUBLIC_KEY` (`pk_test_...`), `PAYSTACK_SECRET_KEY` (`sk_test_...`), and `PAYSTACK_WEBHOOK_SECRET` (from Paystack dashboard). Never put secret keys in frontend code or commit them to GitHub.
4. Deploy. Visit `/api/health`, `/` and `/admin`.
5. In Paystack Dashboard → Developers/API configuration, set webhook URL to `https://YOUR-DOMAIN/api/payments/paystack/webhook`. The server verifies `Paystack-Signature` and accepts the legacy `x-paystack-signature` header as fallback.
6. Test successful, failed, abandoned and duplicate payment flows using test keys. Only after business approval and successful tests, replace test keys with live keys (`pk_live_...`, `sk_live_...`) in Render environment settings and redeploy.

Render secrets guide: https://render.com/docs/configure-environment-variables

## Pages and endpoints
- Customer site: `/`
- Admin dashboard: `/admin`
- Health: `/api/health`
- Paystack webhook: `/api/payments/paystack/webhook`

The initial Coastal Escape package is sample content priced at USD 1,499 per person based on the supplied design. Verify destination, inclusions, supplier availability, dates, cancellation/refund terms and price before selling.

## Launch requirements
- Complete Paystack business verification and USD/international payments enablement; confirm USD settlement account arrangements.
- Add actual supplier inventory, policies, company/contact details, tax handling and customer support.
- Back up and test restore of the persistent SQLite database.
- Add transactional email/SMS, password reset/email verification, CSRF protection, stronger validation, audit logs, monitoring and automated tests before public launch.
- The app records verified payments; it does not itself reserve airline seats/hotels or issue tickets. Supplier contracts/API integrations and admin fulfillment confirmation are still required.

## Local development
```bash
cp .env.example .env
npm install
npm start
```
Requires Node.js 20+.
