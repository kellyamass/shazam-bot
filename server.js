require("dotenv").config();
const express = require("express");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

// ---------- SETTINGS ----------
const {
  WHATSAPP_TOKEN,
  PHONE_NUMBER_ID,
  VERIFY_TOKEN,
  APP_SECRET,
  OWNER_NUMBER,
  MOMO_NUMBER,
  MOMO_NAME,
} = process.env;
const DELIVERY_FEE = Number(process.env.DELIVERY_FEE || 5);
const PORT = process.env.PORT || 3000;
const GRAPH_URL = `https://graph.facebook.com/v21.0/${PHONE_NUMBER_ID}/messages`;
const ORDERS_FILE = path.join(__dirname, "orders.json");

// ---------- MENU (edit prices here) ----------
const MENU = {
  regular: { name: "Regular Shawarma", price: 30 },
  adey: { name: "Adey Hung", price: 40 },
  deluxe: { name: "Deluxe Package", price: 70 },
};

// ---------- STORAGE ----------
function loadOrders() {
  try {
    return JSON.parse(fs.readFileSync(ORDERS_FILE, "utf8"));
  } catch {
    return [];
  }
}
function saveOrders(orders) {
  fs.writeFileSync(ORDERS_FILE, JSON.stringify(orders, null, 2));
}

// Each customer has a "session" that remembers where they are in the chat
const sessions = new Map();
function getSession(phone) {
  if (!sessions.has(phone)) {
    sessions.set(phone, { step: "idle", cart: [], pendingItem: null, address: "" });
  }
  return sessions.get(phone);
}
function resetSession(phone) {
  sessions.set(phone, { step: "idle", cart: [], pendingItem: null, address: "" });
}

// ---------- SENDING MESSAGES ----------
async function send(payload) {
  const res = await fetch(GRAPH_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${WHATSAPP_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
  });
  if (!res.ok) {
    console.error("Send failed:", res.status, await res.text());
  }
}

const sendText = (to, body) => send({ to, type: "text", text: { body } });

const sendButtons = (to, body, buttons) =>
  send({
    to,
    type: "interactive",
    interactive: {
      type: "button",
      body: { text: body },
      action: {
        buttons: buttons.map((b) => ({ type: "reply", reply: { id: b.id, title: b.title } })),
      },
    },
  });

const sendMenu = (to) =>
  send({
    to,
    type: "interactive",
    interactive: {
      type: "list",
      body: { text: "Welcome to Shazam Shawarma! 🌯\nPick what you want to order:" },
      action: {
        button: "See Menu",
        sections: [
          {
            title: "Menu",
            rows: Object.entries(MENU).map(([id, item]) => ({
              id: `item_${id}`,
              title: item.name,
              description: `GH₵${item.price}`,
            })),
          },
        ],
      },
    },
  });

// ---------- HELPERS ----------
function cartTotal(cart) {
  return cart.reduce((sum, line) => sum + MENU[line.item].price * line.qty, 0);
}
function cartText(cart) {
  return cart.map((l) => `• ${l.qty} x ${MENU[l.item].name} = GH₵${MENU[l.item].price * l.qty}`).join("\n");
}

// ---------- CUSTOMER CONVERSATION ----------
// "kind" is "text" (typed message) or "id" (button or list tap)
async function handleCustomer(from, kind, value) {
  const s = getSession(from);
  const lower = String(value).trim().toLowerCase();

  // Words that work at any time
  if (kind === "text" && ["cancel", "stop"].includes(lower)) {
    resetSession(from);
    return sendText(from, "Order cancelled. Send *hi* any time to start again. 🙂");
  }
  if (kind === "text" && ["hi", "hello", "menu", "start", "hey"].includes(lower)) {
    resetSession(from);
    return sendMenu(from);
  }

  // Step: customer picked an item from the list
  if (kind === "id" && value.startsWith("item_")) {
    const item = value.replace("item_", "");
    if (!MENU[item]) return sendMenu(from);
    s.pendingItem = item;
    s.step = "qty";
    return sendText(from, `${MENU[item].name} (GH₵${MENU[item].price}). How many do you want? Send a number, e.g. 2`);
  }

  // Step: waiting for quantity
  if (s.step === "qty" && kind === "text") {
    const qty = parseInt(lower, 10);
    if (!qty || qty < 1 || qty > 20) {
      return sendText(from, "Please send a number between 1 and 20.");
    }
    s.cart.push({ item: s.pendingItem, qty });
    s.pendingItem = null;
    s.step = "cart";
    return sendButtons(from, `Your order so far:\n${cartText(s.cart)}\n\nSubtotal: GH₵${cartTotal(s.cart)}`, [
      { id: "add_more", title: "Add more" },
      { id: "checkout", title: "Checkout" },
      { id: "cancel_order", title: "Cancel" },
    ]);
  }

  if (kind === "id" && value === "add_more") return sendMenu(from);

  if (kind === "id" && value === "cancel_order") {
    resetSession(from);
    return sendText(from, "Order cancelled. Send *hi* any time to start again. 🙂");
  }

  // Step: checkout, ask for delivery details
  if (kind === "id" && value === "checkout") {
    if (s.cart.length === 0) return sendMenu(from);
    s.step = "address";
    return sendText(
      from,
      "Almost done! Please send your *name*, *hostel* and *room number* in one message.\nExample: Kofi, Golden Paradise Hostel, Room 12"
    );
  }

  // Step: waiting for delivery details
  if (s.step === "address" && kind === "text") {
    s.address = String(value).trim();
    s.step = "confirm";
    const sub = cartTotal(s.cart);
    return sendButtons(
      from,
      `Please confirm your order:\n${cartText(s.cart)}\n\nSubtotal: GH₵${sub}\nDelivery: GH₵${DELIVERY_FEE}\n*Total: GH₵${sub + DELIVERY_FEE}*\n\nDeliver to: ${s.address}`,
      [
        { id: "confirm_order", title: "Confirm" },
        { id: "cancel_order", title: "Cancel" },
      ]
    );
  }

  // Step: customer confirmed
  if (kind === "id" && value === "confirm_order" && s.step === "confirm") {
    const orders = loadOrders();
    const id = 1001 + orders.length;
    const sub = cartTotal(s.cart);
    const order = {
      id,
      phone: from,
      items: s.cart,
      subtotal: sub,
      delivery: DELIVERY_FEE,
      total: sub + DELIVERY_FEE,
      address: s.address,
      status: "NEW",
      createdAt: new Date().toISOString(),
    };
    orders.push(order);
    saveOrders(orders);

    await sendText(
      from,
      `✅ Order #${id} received!\n\nTotal: *GH₵${order.total}*\nPlease pay by MoMo to:\n*${MOMO_NUMBER}* (${MOMO_NAME})\nUse *${id}* as the reference.\n\nWe will start preparing once payment is confirmed. We will message you here. 🌯`
    );

    if (OWNER_NUMBER) {
      await sendText(
        OWNER_NUMBER,
        `🆕 NEW ORDER #${id}\n${cartText(order.items)}\nDelivery: GH₵${order.delivery}\nTOTAL: GH₵${order.total}\nAddress: ${order.address}\nCustomer: wa.me/${from}\n\nReply with:\nPAID ${id}\nOTW ${id}\nDELIVERED ${id}`
      );
    }
    resetSession(from);
    return;
  }

  // Anything else: show the menu again
  return sendMenu(from);
}

// ---------- OWNER COMMANDS ----------
// Owner sends: PAID 1001, OTW 1001, DELIVERED 1001, ORDERS
async function handleOwner(from, text) {
  const lower = text.trim().toLowerCase();

  if (lower === "orders") {
    const open = loadOrders().filter((o) => o.status !== "DELIVERED");
    if (open.length === 0) return sendText(from, "No open orders. 🎉");
    return sendText(
      from,
      open.map((o) => `#${o.id} | ${o.status} | GH₵${o.total} | ${o.address}`).join("\n")
    );
  }

  const match = lower.match(/^(paid|otw|delivered)\s+(\d+)$/);
  if (!match) return false; // not an owner command

  const [, command, idText] = match;
  const orders = loadOrders();
  const order = orders.find((o) => o.id === Number(idText));
  if (!order) {
    await sendText(from, `Order #${idText} not found.`);
    return true;
  }

  const messages = {
    paid: ["PAID", `💰 Payment received for order #${order.id}. Thank you! We are preparing your shawarma now. 🌯`],
    otw: ["ON_THE_WAY", `🛵 Your order #${order.id} is on the way to ${order.address}. Please be ready to receive it!`],
    delivered: ["DELIVERED", `✅ Order #${order.id} delivered. Enjoy! Send *hi* to order again. 😊`],
  };
  order.status = messages[command][0];
  saveOrders(orders);
  await sendText(order.phone, messages[command][1]);
  await sendText(from, `Order #${order.id} marked ${order.status}. Customer notified.`);
  return true;
}

// ---------- WEB SERVER ----------
const app = express();

// Keep the raw body so we can check Meta's signature
app.use(
  express.json({
    verify: (req, _res, buf) => {
      req.rawBody = buf;
    },
  })
);

app.get("/", (_req, res) => res.send("Shazam Shawarma bot is running 🌯"));

// Meta calls this once to check your webhook
app.get("/webhook", (req, res) => {
  if (req.query["hub.mode"] === "subscribe" && req.query["hub.verify_token"] === VERIFY_TOKEN) {
    return res.status(200).send(req.query["hub.challenge"]);
  }
  res.sendStatus(403);
});

// Meta sends every new WhatsApp message here
app.post("/webhook", async (req, res) => {
  // Check the message really came from Meta (if APP_SECRET is set)
  if (APP_SECRET) {
    const sig = req.get("x-hub-signature-256") || "";
    const expected = "sha256=" + crypto.createHmac("sha256", APP_SECRET).update(req.rawBody).digest("hex");
    if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) {
      return res.sendStatus(401);
    }
  }

  res.sendStatus(200); // reply fast so Meta does not retry

  try {
    const message = req.body?.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    if (!message) return; // status updates etc.

    const from = message.from;
    let kind = null;
    let value = null;

    if (message.type === "text") {
      kind = "text";
      value = message.text.body;
    } else if (message.type === "interactive") {
      kind = "id";
      value = message.interactive.list_reply?.id || message.interactive.button_reply?.id;
    } else {
      return sendText(from, "Sorry, I only understand text messages. Send *hi* to see the menu. 🌯");
    }

    if (from === OWNER_NUMBER && kind === "text") {
      const handled = await handleOwner(from, value);
      if (handled !== false) return;
    }

    await handleCustomer(from, kind, value);
  } catch (err) {
    console.error("Error handling message:", err);
  }
});

app.listen(PORT, () => console.log(`Bot running on port ${PORT}`));
