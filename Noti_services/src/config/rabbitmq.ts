import amqp, { Channel } from "amqplib";

export let channel: Channel;
let connection: Awaited<ReturnType<typeof amqp.connect>>;

export const QUEUE = "task_created";
export const DLX = "task_created.dlx";
export const DLQ = "task_created.dlq";
const DEAD_ROUTING_KEY = "task_created.dead";

async function setupTopology(ch: Channel): Promise<void> {
  // Dead letter exchange and queue: where rejected messages end up
  await ch.assertExchange(DLX, "direct", { durable: true });
  await ch.assertQueue(DLQ, { durable: true });
  await ch.bindQueue(DLQ, DLX, DEAD_ROUTING_KEY);

  // Main queue: durable, and rejected messages are routed to the DLX
  await ch.assertQueue(QUEUE, {
    durable: true,
    arguments: {
      "x-dead-letter-exchange": DLX,
      "x-dead-letter-routing-key": DEAD_ROUTING_KEY,
    },
  });
}

export async function connectToRabbitMQ(): Promise<void> {
  connection = await amqp.connect(
    process.env.RABBITMQ_URL || "amqp://rabbitmq",
  );
  channel = await connection.createChannel();
  await setupTopology(channel);
  console.log("Notification service is listening to messages");
}
