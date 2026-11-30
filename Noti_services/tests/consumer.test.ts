import { handleTaskCreated } from "../src/consumers/taskCreatedConsumer";
import { transporter } from "../src/config/mailer";
import { channel } from "../src/config/rabbitmq";

jest.mock("../src/config/mailer", () => ({
  transporter: { sendMail: jest.fn() },
}));
jest.mock("../src/config/rabbitmq", () => ({
  channel: { ack: jest.fn(), nack: jest.fn() },
}));

const sendMail = transporter.sendMail as jest.Mock;
const ack = channel.ack as jest.Mock;
const nack = channel.nack as jest.Mock;

function makeMessage(data: object): any {
  return { content: Buffer.from(JSON.stringify(data)) };
}

test("sends an email and acknowledges the message", async () => {
  const msg = makeMessage({
    taskId: "1",
    userId: "user-1",
    title: "Write docs",
    userEmail: "ada@example.com",
  });

  await handleTaskCreated(msg);

  expect(sendMail).toHaveBeenCalledTimes(1);
  expect(sendMail.mock.calls[0][0].to).toBe("ada@example.com");
  expect(ack).toHaveBeenCalledWith(msg);
  expect(nack).not.toHaveBeenCalled();
});

test("does not send an email when userEmail is missing", async () => {
  const msg = makeMessage({
    taskId: "1",
    userId: "user-1",
    title: "Write docs",
  });

  await handleTaskCreated(msg);

  expect(sendMail).not.toHaveBeenCalled();
  expect(ack).toHaveBeenCalledWith(msg);
});

test("sends the message to the dead letter queue when the email fails", async () => {
  sendMail.mockRejectedValueOnce(new Error("SMTP down"));
  const msg = makeMessage({
    taskId: "1",
    userId: "user-1",
    title: "Write docs",
    userEmail: "ada@example.com",
  });

  await handleTaskCreated(msg);

  expect(nack).toHaveBeenCalledWith(msg, false, false);
  expect(ack).not.toHaveBeenCalled();
});

test("sends an unreadable message to the dead letter queue", async () => {
  const msg: any = { content: Buffer.from("this is not json") };

  await handleTaskCreated(msg);

  expect(nack).toHaveBeenCalledWith(msg, false, false);
  expect(sendMail).not.toHaveBeenCalled();
});
