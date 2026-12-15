export default {
  fetch: () => new Response("cfmail"),
  email: async () => {},
} satisfies ExportedHandler<Env>;
