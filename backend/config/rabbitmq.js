import amqp from 'amqplib';

const NOTIFICATION_QUEUE = 'notifications.email.v2';
const DEAD_LETTER_EXCHANGE = 'notifications.dead.v2';
const DEAD_LETTER_QUEUE = 'notifications.email.dead.v2';
const RETRY_EXCHANGE = 'notifications.retry.v2';
const RETRY_QUEUE = 'notifications.email.retry.v2';

let connection;
let publishChannel;
let consumerChannel;
let reconnectTimer;
let connecting;
let notificationHandler;

export async function connectRabbitMQ() {
  if (connection && publishChannel && consumerChannel) return;
  if (connecting) return connecting;

  connecting = (async () => {
    const configuredUrl = process.env.RABBITMQ_URL;
    const uri = configuredUrl || (() => {
      const host = process.env.RABBITMQ_HOST;
      const user = process.env.RABBITMQ_DEFAULT_USER;
      const password = process.env.RABBITMQ_DEFAULT_PASS;
      if (!host || !user || !password) return undefined;
      return `amqp://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:5672`;
    })();
    if (!uri) throw new Error('RABBITMQ_URL is required');

    const nextConnection = await amqp.connect(uri);
    const nextPublisher = await nextConnection.createConfirmChannel();
    const nextConsumer = await nextConnection.createChannel();

    await nextPublisher.assertExchange(DEAD_LETTER_EXCHANGE, 'direct', { durable: true });
    await nextPublisher.assertQueue(DEAD_LETTER_QUEUE, { durable: true });
    await nextPublisher.bindQueue(DEAD_LETTER_QUEUE, DEAD_LETTER_EXCHANGE, NOTIFICATION_QUEUE);
    await nextPublisher.assertExchange(RETRY_EXCHANGE, 'direct', { durable: true });
    await nextPublisher.assertQueue(RETRY_QUEUE, {
      durable: true,
      arguments: {
        'x-message-ttl': 30000,
        'x-dead-letter-exchange': '',
        'x-dead-letter-routing-key': NOTIFICATION_QUEUE,
      },
    });
    await nextPublisher.bindQueue(RETRY_QUEUE, RETRY_EXCHANGE, `${NOTIFICATION_QUEUE}.retry`);
    await nextPublisher.assertQueue(NOTIFICATION_QUEUE, {
      durable: true,
      arguments: {
        'x-dead-letter-exchange': RETRY_EXCHANGE,
        'x-dead-letter-routing-key': `${NOTIFICATION_QUEUE}.retry`,
      },
    });

    connection = nextConnection;
    publishChannel = nextPublisher;
    consumerChannel = nextConsumer;

    nextConnection.on('close', () => {
      connection = undefined;
      publishChannel = undefined;
      consumerChannel = undefined;
      clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        connectRabbitMQ()
          .then(() => notificationHandler && consumeEmailNotifications(notificationHandler))
          .catch((error) => console.error('RabbitMQ reconnect failed:', error.message));
      }, 3000);
      reconnectTimer.unref?.();
    });
    nextConnection.on('error', (error) => console.error('RabbitMQ connection error:', error.message));
  })();

  try {
    await connecting;
  } finally {
    connecting = undefined;
  }
}

export async function publishEmailNotification(payload) {
  await connectRabbitMQ();
  publishChannel.sendToQueue(
    NOTIFICATION_QUEUE,
    Buffer.from(JSON.stringify(payload)),
    { persistent: true, contentType: 'application/json' },
  );
  await publishChannel.waitForConfirms();
}

export async function consumeEmailNotifications(handler) {
  notificationHandler = handler;
  await connectRabbitMQ();
  await consumerChannel.prefetch(1);
  await consumerChannel.consume(NOTIFICATION_QUEUE, async (message) => {
    if (!message) return;
    try {
      await handler(JSON.parse(message.content.toString()));
      consumerChannel.ack(message);
    } catch (error) {
      const failures = Number(
        message.properties.headers?.['x-death']?.find((entry) => entry.queue === NOTIFICATION_QUEUE)?.count || 0,
      );
      if (failures >= 2) {
        console.error('Notification failed after retries; sent to dead-letter queue:', error.message);
        try {
          publishChannel.publish(
            DEAD_LETTER_EXCHANGE,
            NOTIFICATION_QUEUE,
            message.content,
            { ...message.properties, persistent: true },
          );
          await publishChannel.waitForConfirms();
          consumerChannel.ack(message);
        } catch (publishError) {
          console.error('Could not publish to notification dead-letter queue:', publishError.message);
          try { consumerChannel.nack(message, false, true); } catch {}
        }
      } else {
        console.error('Notification failed; retry scheduled:', error.message);
        try { consumerChannel.nack(message, false, false); } catch {}
      }
    }
  });
}

export async function disconnectRabbitMQ() {
  clearTimeout(reconnectTimer);
  await Promise.allSettled([publishChannel?.close(), consumerChannel?.close()]);
  await connection?.close();
  connection = undefined;
  publishChannel = undefined;
  consumerChannel = undefined;
}
