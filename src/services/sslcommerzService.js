// External API: SSLCommerz Payment Gateway (sandbox mode).
// Controllers call this service; they never talk to SSLCommerz directly.

const IS_SANDBOX = process.env.SSLCOMMERZ_IS_SANDBOX !== 'false';
const STORE_ID = process.env.SSLCOMMERZ_STORE_ID || '';
const STORE_PASSWD = process.env.SSLCOMMERZ_STORE_PASSWD || '';

const BASE_API_URL = IS_SANDBOX
  ? 'https://sandbox.sslcommerz.com'
  : 'https://securepay.sslcommerz.com';

const INIT_URL = `${BASE_API_URL}/gwprocess/v4/api.php`;
const VALIDATION_URL = `${BASE_API_URL}/validator/api/validationserverAPI.php`;
const TIMEOUT_MS = 12000;

/**
 * Initiates a payment session with SSLCommerz and returns the GatewayPageURL.
 * @param {object} payload - SSLCommerz v4 session parameters
 * @returns {Promise<{success: boolean, gatewayUrl?: string, sessionKey?: string, raw?: object, error?: string}>}
 */
const initPayment = async (payload) => {
  if (!STORE_ID || !STORE_PASSWD) {
    return {
      success: false,
      error: 'SSLCommerz credentials are not configured in .env.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const body = new URLSearchParams({
      store_id: STORE_ID,
      store_passwd: STORE_PASSWD,
      currency: 'BDT',
      shipping_method: 'NO',
      product_category: 'Education',
      product_profile: 'general',
      cus_add1: 'Dhaka',
      cus_city: 'Dhaka',
      cus_postcode: '1000',
      cus_country: 'Bangladesh',
      ...payload,
    });

    const response = await fetch(INIT_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: body.toString(),
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        success: false,
        error: `SSLCommerz responded with HTTP ${response.status}`,
      };
    }

    const data = await response.json();
    if (data.status !== 'SUCCESS' || !data.GatewayPageURL) {
      return {
        success: false,
        error: data.failedreason || 'SSLCommerz failed to create payment session.',
        raw: data,
      };
    }

    return {
      success: true,
      gatewayUrl: data.GatewayPageURL,
      sessionKey: data.sessionkey || null,
      raw: data,
    };
  } catch (err) {
    console.error('SSLCommerz initPayment error:', err.message);
    return {
      success: false,
      error: err.name === 'AbortError' ? 'Payment gateway timed out.' : err.message,
    };
  } finally {
    clearTimeout(timer);
  }
};

/**
 * Validates a completed transaction against SSLCommerz's Order Validation API.
 * Only transactions confirmed as VALID or VALIDATED should be marked as paid.
 * @param {string} valId - Validation ID sent by SSLCommerz callback
 * @returns {Promise<{valid: boolean, data?: object, error?: string}>}
 */
const validateTransaction = async (valId) => {
  if (!valId) {
    return { valid: false, error: 'Missing validation ID (val_id).' };
  }
  if (!STORE_ID || !STORE_PASSWD) {
    return { valid: false, error: 'SSLCommerz credentials are not configured in .env.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    const query = new URLSearchParams({
      val_id: String(valId),
      store_id: STORE_ID,
      store_passwd: STORE_PASSWD,
      v: '1',
      format: 'json',
    });

    const response = await fetch(`${VALIDATION_URL}?${query.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });

    if (!response.ok) {
      return {
        valid: false,
        error: `SSLCommerz validation responded with HTTP ${response.status}`,
      };
    }

    const data = await response.json();
    const isValidStatus = data.status === 'VALID' || data.status === 'VALIDATED';

    return {
      valid: isValidStatus,
      data,
      error: isValidStatus ? undefined : `Gateway status: ${data.status || 'INVALID'}`,
    };
  } catch (err) {
    console.error('SSLCommerz validateTransaction error:', err.message);
    return {
      valid: false,
      error: err.name === 'AbortError' ? 'Validation request timed out.' : err.message,
    };
  } finally {
    clearTimeout(timer);
  }
};

module.exports = {
  initPayment,
  validateTransaction,
};
