// Email-sender adapter. The real provider is still undecided (docs/CONTEXT.md §6), so only
// a console sender (dev) and an in-memory sender (tests) exist.
export interface Email { to: string; subject: string; text: string }
export interface EmailSender { send(email: Email): Promise<void> }

export class ConsoleEmailSender implements EmailSender {
  constructor(private log: (line: string) => void = (l) => console.log(l)) {}
  async send(email: Email) {
    this.log(JSON.stringify({ event: "email.sent", to: email.to, subject: email.subject }));
  }
}

export class MemoryEmailSender implements EmailSender {
  sent: Email[] = [];
  failNext = false;
  async send(email: Email) {
    if (this.failNext) throw new Error("send failed");
    this.sent.push(email);
  }
}
