export default {
  fetch: () => new Response("cfmail"),
  // ponytail: reject until inbound storage lands, so catch-all mail bounces instead of vanishing
  email: async (message) => message.setReject("Mailbox not ready"),
} satisfies ExportedHandler<Env>;
