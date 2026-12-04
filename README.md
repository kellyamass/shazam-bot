# Shazam Shawarma WhatsApp Bot

Customers chat on WhatsApp, pick shawarma, give their hostel, and get MoMo payment details. You get every order on your own WhatsApp and update the customer with simple commands.

## 1. Install (free)

1. Install Node.js 18 or newer from https://nodejs.org (choose LTS).
2. Open a terminal in this folder and run:
   ```
   npm install
   ```
3. Copy `.env.example` to `.env` and fill it in (steps below).

## 2. Get your WhatsApp API keys (free)

1. Go to https://developers.facebook.com and log in. Click **My Apps > Create App**, choose **Business**.
2. Add the **WhatsApp** product to the app.
3. Open **WhatsApp > API Setup**. You will see:
   - **Temporary access token** → put in `WHATSAPP_TOKEN`
   - **Phone number ID** → put in `PHONE_NUMBER_ID`
4. Under "To", add YOUR WhatsApp number as a test recipient and verify it with the code.
5. Put your number in `OWNER_NUMBER` like `233241234567` (no `+`, no spaces).
6. Put your MoMo number and name in `MOMO_NUMBER` and `MOMO_NAME`.

## 3. Run it

```
npm start
```

## 4. Connect the webhook

Meta needs a public link to your computer.

1. In a second terminal run: `npx ngrok http 3000` (free ngrok account needed) and copy the `https://...` link.
2. In Meta: **WhatsApp > Configuration > Webhook > Edit**.
   - Callback URL: `https://YOUR-LINK/webhook`
   - Verify token: the same word as `VERIFY_TOKEN` in `.env`
3. Click **Verify and save**, then subscribe to the **messages** field.

## 5. Test

Send `hi` to the test number from WhatsApp. Pick an item, send a quantity, checkout, send your hostel, confirm.

## Owner commands (send these to the bot from your number)

| Message | What happens |
|---|---|
| `PAID 1001` | Customer is told payment is received |
| `OTW 1001` | Customer is told the rider is on the way |
| `DELIVERED 1001` | Customer is told order is delivered |
| `ORDERS` | Lists all open orders |

## Important things to know

- **Temporary token expires in 24 hours.** For a permanent one: Business Settings > Users > System Users > create one, give it your app, generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`.
- **Test number limit:** the free test number can only message numbers you add as recipients (max 5). To serve real customers, add your own business phone number in API Setup (it must not already be on normal WhatsApp).
- **24-hour rule:** the bot can only message someone freely within 24 hours of their last message. Send the bot any message (like `ORDERS`) each day so it can notify you of new orders.
- **Keep it online:** ngrok only works while your computer is on. For 24/7, deploy to a free host like Render.com.
- Orders are saved in `orders.json`. Never share your `.env` file.
