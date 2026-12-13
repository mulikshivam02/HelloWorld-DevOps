// Test double for the Razorpay SDK. Orders are kept in memory so that
// orders.fetch returns what orders.create made. Used automatically by Jest.
const orders = new Map()
let counter = 0

const defaultCreate = async (options) => {
  counter += 1
  const order = {
    id: `order_test_${counter}`,
    entity: "order",
    amount: options.amount,
    amount_paid: 0,
    amount_due: options.amount,
    currency: options.currency,
    receipt: options.receipt,
    status: "created",
    notes: options.notes || {},
    created_at: Math.floor(Date.now() / 1000),
  }
  orders.set(order.id, order)
  return order
}

const defaultFetch = async (orderId) => {
  const order = orders.get(orderId)
  if (!order) {
    const error = new Error("The id provided does not exist")
    error.statusCode = 400
    throw error
  }
  return order
}

const create = jest.fn(defaultCreate)
const fetch = jest.fn(defaultFetch)

class Razorpay {
  constructor(options) {
    this.key_id = options.key_id
    this.orders = { create, fetch }
  }
}

Razorpay.__orders = orders
Razorpay.__create = create
Razorpay.__fetch = fetch
Razorpay.__reset = () => {
  orders.clear()
  counter = 0
  create.mockReset()
  create.mockImplementation(defaultCreate)
  fetch.mockReset()
  fetch.mockImplementation(defaultFetch)
}

module.exports = Razorpay
