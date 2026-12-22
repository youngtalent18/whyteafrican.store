import Order from '../model/orderModel.js';
import User from '../model/userModel.js';
import { sendOrderEmailToAdmin, sendOrderEmailToUser } from '../lib/utils/sendOrderEmail.js';
import { consumeEmailNotifications } from '../config/rabbitmq.js';

export async function startNotificationWorker() {
  await consumeEmailNotifications(async ({ orderId, userId }) => {
    const [order, user] = await Promise.all([
      Order.findById(orderId),
      User.findById(userId),
    ]);
    if (!order || !user) throw new Error('Order or customer no longer exists');

    const results = await Promise.allSettled([
      sendOrderEmailToUser(order, user),
      sendOrderEmailToAdmin(order, user),
    ]);
    const failures = results.filter((result) => result.status === 'rejected');
    if (failures.length) {
      throw new Error(`Failed to send ${failures.length} order email(s)`);
    }
  });
  console.log('Email notification worker is consuming');
}
