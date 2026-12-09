package org.cibseven.example.claims;

import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Queue;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ConcurrentLinkedQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;
import tools.jackson.databind.node.ArrayNode;
import tools.jackson.databind.node.ObjectNode;

/**
 * An OpenAI-compatible chat completions endpoint with scripted answers, in place of a language model. The AI agent
 * connector reaches it through OPENAI_BASE_URL, which the Maven build sets for the tests (pom.xml, surefire) to
 * {@code http://127.0.0.1:<free port>/v1}; no request leaves the machine and no key is needed.
 * <p>
 * The answer depends on the request, not on the order of the calls, because the engine runs the steps of a case
 * asynchronously:
 * <ul>
 * <li>"Check views with AI": the views JSON, from the claim number and the number of attached photos</li>
 * <li>"Mark damage with AI": one box per photo</li>
 * <li>"Write letter to customer": a letter, or the draft a test set for the claim number</li>
 * <li>the claim agent: the next tool call, from the conversation so far (see {@link #agentAnswer}), text only for a
 * claim a test set with {@link #agentAnswersWithTextOnly}, steps outside the instruction a test set with
 * {@link #agentDeviates}, or a tool that does not exist ({@link #agentInventsTool})</li>
 * </ul>
 * Every request and answer is written to target/fake-model/ (attachments shortened), to see what the connector sends.
 */
final class FakeChatModel implements AutoCloseable {

  /** One request to the fake: which step asked and what it sent. */
  record Call(String kind, JsonNode request) {

    /** Text of all messages, attachments left out. */
    String text() {
      return text(false);
    }

    /** Text of the user messages only, without the instruction. */
    String userText() {
      return text(true);
    }

    private String text(boolean userOnly) {
      StringBuilder text = new StringBuilder();
      for (JsonNode message : request.path("messages")) {
        if (userOnly && !"user".equals(message.path("role").asString(""))) {
          continue;
        }
        JsonNode content = message.path("content");
        if (content.isString()) {
          text.append(content.asString()).append('\n');
        } else {
          for (JsonNode part : content) {
            if ("text".equals(part.path("type").asString(""))) {
              text.append(part.path("text").asString("")).append('\n');
            }
          }
        }
      }
      return text.toString();
    }

    /** Types of the attachments in the request, e.g. ["image_url", "image_url"]. */
    List<String> attachments() {
      List<String> types = new ArrayList<>();
      for (JsonNode message : request.path("messages")) {
        for (JsonNode part : message.path("content")) {
          String type = part.path("type").asString("");
          if (!type.equals("text") && !type.isEmpty()) {
            types.add(type);
          }
        }
      }
      return types;
    }
  }

  private static final ObjectMapper JSON = JsonMapper.builder().build();
  private static final Pattern CLAIM = Pattern.compile("claim (S-[A-Z0-9-]+)|Claim number: (S-[A-Z0-9-]+)");

  private final HttpServer server;
  private final ExecutorService executor = Executors.newFixedThreadPool(4);
  private final String apiKey;
  private final Path logDirectory;
  private final AtomicInteger counter = new AtomicInteger();
  private final List<Call> calls = new CopyOnWriteArrayList<>();
  private final Map<String, String> letterDrafts = new ConcurrentHashMap<>();
  private final Set<String> textOnlyClaims = ConcurrentHashMap.newKeySet();
  private final Set<String> notRealClaims = ConcurrentHashMap.newKeySet();
  private final Map<String, Queue<Deviation>> deviations = new ConcurrentHashMap<>();
  private final Map<String, Invention> inventions = new ConcurrentHashMap<>();
  private final Map<String, List<String>> agentToolCalls = new ConcurrentHashMap<>();
  private final List<String> failures = new CopyOnWriteArrayList<>();

  private FakeChatModel(HttpServer server, String apiKey, Path logDirectory) {
    this.server = server;
    this.apiKey = apiKey;
    this.logDirectory = logDirectory;
  }

  /**
   * Starts the fake on the loopback port of OPENAI_BASE_URL. Refuses to start if OPENAI_BASE_URL is not a loopback
   * address, so that a test never talks to a real model: run the tests with Maven, or set the variables of the
   * surefire configuration in pom.xml in the IDE.
   */
  static FakeChatModel start(Path logDirectory) throws IOException {
    String baseUrl = System.getenv("OPENAI_BASE_URL");
    if (baseUrl == null || !baseUrl.matches("http://127\\.0\\.0\\.1:\\d+/v1/?")) {
      throw new IllegalStateException("OPENAI_BASE_URL must point to the fake model on http://127.0.0.1:<port>/v1, "
          + "but is " + baseUrl + ". Run the tests with Maven (mvn verify), which sets it.");
    }
    HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", URI.create(baseUrl).getPort()), 0);
    FakeChatModel fake = new FakeChatModel(server, System.getenv("OPENAI_API_KEY"), logDirectory);
    Files.createDirectories(logDirectory);
    server.createContext("/v1/chat/completions", fake::handle);
    server.setExecutor(fake.executor);
    server.start();
    return fake;
  }

  /** Forgets the calls of earlier tests. */
  void reset() {
    calls.clear();
    agentToolCalls.clear();
    letterDrafts.clear();
    textOnlyClaims.clear();
    notRealClaims.clear();
    deviations.clear();
    inventions.clear();
    failures.clear();
  }

  /** The letter the fake writes for this claim number, instead of a correct one. */
  void letterDraft(String claimNumber, String draft) {
    letterDrafts.put(claimNumber, draft);
  }

  /** For this claim number the photo check answers that the pictures are not real photos (photosReal false). */
  void photosNotReal(String claimNumber) {
    notRealClaims.add(claimNumber);
  }

  /** For this claim number the agent calls no tool and answers with text only, which ends its sub-process. */
  void agentAnswersWithTextOnly(String claimNumber) {
    textOnlyClaims.add(claimNumber);
  }

  /**
   * For this claim number the agent leaves its instruction once: when the activity {@code after} has just finished
   * (or, with {@code "while:<activity>"}, while it runs and the agent would only say that it waits), it calls the tool
   * {@code then} instead of the step the instruction asks for, or, if {@code then} is null, it answers with text only,
   * which ends its sub-process while nothing runs. Several deviations apply in the order they were added, each once.
   */
  void agentDeviates(String claimNumber, String after, String then) {
    deviations.computeIfAbsent(claimNumber, c -> new ConcurrentLinkedQueue<>()).add(new Deviation(after, then));
  }

  /**
   * For this claim number the agent first calls a tool that is not in the model, {@code times} times in a row (one call
   * per step), and only then does what the instruction asks; the engine answers each such call with a refusal.
   */
  void agentInventsTool(String claimNumber, String tool, int times) {
    inventions.put(claimNumber, new Invention(tool, new AtomicInteger(times)));
  }

  List<Call> calls(String kind) {
    return calls.stream().filter(c -> c.kind().equals(kind)).toList();
  }

  /** Requests the fake could not answer; a test fails if there are any. */
  List<String> failures() {
    return List.copyOf(failures);
  }

  @Override
  public void close() {
    server.stop(0);
    executor.shutdownNow();
  }

  private void handle(HttpExchange exchange) throws IOException {
    try (exchange) {
      byte[] body;
      try (InputStream in = exchange.getRequestBody()) {
        body = in.readAllBytes();
      }
      int nr = counter.incrementAndGet();
      JsonNode request = JSON.readTree(body);
      String system = systemPrompt(request);
      String kind = system.startsWith("You check photos") ? "views"
          : system.startsWith("You mark damage") ? "boxes"
          : system.startsWith("You write a short letter") ? "letter"
          : "agent";
      Call call = new Call(kind, request);
      calls.add(call);
      Files.writeString(logDirectory.resolve(String.format("%03d-%s-request.json", nr, kind)),
          JSON.writerWithDefaultPrettyPrinter().writeValueAsString(withoutAttachmentData(request)));

      if (!("Bearer " + apiKey).equals(exchange.getRequestHeaders().getFirst("Authorization"))) {
        failures.add(nr + ": request without the test key");
      }
      ObjectNode response;
      try {
        response = switch (kind) {
          case "views" -> text(notRealClaims.contains(claimNumber(call))
              ? viewsAnswer(call).replaceFirst("\\{", "{\"photosReal\": false, ")
              : viewsAnswer(call));
          case "boxes" -> text(boxesAnswer(call));
          case "letter" -> text(letterAnswer(call));
          default -> agentAnswer(call);
        };
      } catch (RuntimeException e) {
        failures.add(nr + " (" + kind + "): " + e.getMessage());
        response = text("The fake model cannot answer this request: " + e.getMessage());
      }
      byte[] answer = JSON.writeValueAsBytes(response);
      Files.write(logDirectory.resolve(String.format("%03d-%s-response.json", nr, kind)), answer);
      exchange.getResponseHeaders().set("Content-Type", "application/json");
      exchange.sendResponseHeaders(200, answer.length);
      try (OutputStream out = exchange.getResponseBody()) {
        out.write(answer);
      }
    }
  }

  // --- Photo check ---

  private static String viewsAnswer(Call call) {
    String claim = claimNumber(call);
    long photos = call.attachments().stream().filter(t -> t.equals("image_url")).count();
    if ("S-2026-0042".equals(claim) && photos == 1) {
      // Only the close-up: overview and license plate are missing
      return "{\"missingViews\": [\"Overview\", \"License plate\"], \"licensePlate\": \"\", "
          + "\"photoFinding\": \"The close-up shows a damaged front right "
          + "fender and a cracked headlight, as described.\"}";
    }
    if ("S-2026-0042".equals(claim)) {
      // The customer sent the edited overview with another license plate
      return "{\"missingViews\": [], \"licensePlate\": \"KL 4711\", "
          + "\"photoFinding\": \"Overview and close-up show the damage at the front right, as described.\"}";
    }
    return "{\"missingViews\": [], \"licensePlate\": \"LB-CB 4711\", "
        + "\"photoFinding\": \"Scratches on the front right bumper, as described.\"}";
  }

  private static String boxesAnswer(Call call) {
    long photos = call.attachments().stream().filter(t -> t.equals("image_url")).count();
    StringBuilder boxes = new StringBuilder("{\"boxes\": [");
    for (int i = 1; i <= photos; i++) {
      boxes.append(i > 1 ? ", " : "").append("{\"photo\": ").append(i)
          .append(", \"part\": \"front right fender\", \"box\": [550, 400, 800, 700], \"sure\": ")
          // the first box sure, the others not, so that both reach the UI
          .append(i == 1).append("}");
    }
    return boxes.append("]}").toString();
  }

  // --- Letter to the customer ---

  private String letterAnswer(Call call) {
    String claim = claimNumber(call);
    String draft = letterDrafts.get(claim);
    if (draft != null) {
      return draft;
    }
    String text = call.text();
    Matcher name = Pattern.compile("Customer name: (.+)").matcher(text);
    String customer = name.find() ? name.group(1).trim() : "customer";
    boolean settled = text.contains("Decision: Settlement");
    return "Dear " + customer + ",\n\nthank you for reporting claim " + claim + " about the damage to your car. "
        + (settled ? "We cover the damage and will be in touch about the next steps."
            : "We are examining the damage more closely and will be in touch afterwards.")
        + "\n\nKind regards\nYour Motor Insurance";
  }

  // --- The claim agent ---

  /**
   * The next step of the claim agent, as the instruction in claim-handling.bpmn asks for it. The connector sends the
   * whole conversation of the ad hoc sub-process; its last user message starts with the state block of CIB seven
   * (finishedSinceLastTurn, stillRunning, calledThisTurn). From that block:
   * <ol>
   * <li>after completeScope: the summary for the claim file</li>
   * <li>first turn: checkPhotos</li>
   * <li>after a tool call in this turn whose activity still runs: a sentence saying what the agent waits for</li>
   * <li>checkPhotos finished: requestPhotos with the missing views (once), otherwise decideCase; the proposal is
   * review if the forensics finding notes editing, otherwise settle</li>
   * <li>requestPhotos finished: checkPhotos again if a photo came, otherwise decideCase with review</li>
   * <li>decideCase finished: completeScope</li>
   * </ol>
   * An activity can also finish within the turn that started it, e.g. when a person completes the task while the
   * agent still writes its answer; its result then counts as well.
   */
  private ObjectNode agentAnswer(Call call) {
    String claim = claimNumber(call);
    if (textOnlyClaims.contains(claim)) {
      return text("Claim " + claim + " looks plausible to me; the damage seems to match the description.");
    }
    JsonNode messages = call.request().path("messages");
    JsonNode state = scopeState(messages.get(messages.size() - 1).path("content").asString(""));
    List<String> calledThisTurn = strings(state.path("calledThisTurn"));
    if (calledThisTurn.contains("completeScope")) {
      String conversation = call.text();
      boolean settled = conversation.contains("\"decision\":\"settle\"");
      return text(settled
          ? "Claim " + claim + " was released for settlement. The photos are complete and show the described damage, "
              + "and the image forensics found no anomalies."
          : "Claim " + claim + " was handed over for review. The image forensics noted traces of editing on a photo, "
              + "so the claims handler wants a closer look before any settlement.");
    }
    Invention invention = inventions.get(claim);
    if (invention != null && invention.times().getAndDecrement() > 0) {
      return agentCalls(claim, invention.tool(), Map.of("reason", "It looks fine to me."));
    }
    // What the agent called so far comes from the conversation itself, not from earlier cases of the same claim number:
    // the same claim may run more than once. A tool the agent invented started nothing
    List<String> calledBefore = conversationToolCalls(messages).stream()
        .filter(name -> invention == null || !name.equals(invention.tool())).toList();
    JsonNode finished = state.path("finishedSinceLastTurn");
    if (finished.isEmpty() && calledBefore.isEmpty()) {
      return agentCalls(claim, "checkPhotos", Map.of("reason", "First check of the photos and the claim report."));
    }
    if (finished.isEmpty()) {
      List<String> running = strings(state.path("stillRunning"));
      Deviation whileRunning = running.isEmpty() ? null : deviation(claim, "while:" + running.get(0));
      if (whileRunning != null) {
        return deviate(claim, whileRunning);
      }
      return text(running.isEmpty() ? "I am waiting." : "I am waiting for " + String.join(" and ", running) + ".");
    }
    JsonNode last = finished.get(finished.size() - 1);
    JsonNode results = last.path("results");
    Deviation deviation = deviation(claim, last.path("activityId").asString(""));
    if (deviation != null) {
      return deviate(claim, deviation);
    }
    return switch (last.path("activityId").asString("")) {
      case "checkPhotos" -> {
        String missing = results.path("missingViews").asString("");
        if (!missing.isBlank() && !calledBefore.contains("requestPhotos")) {
          yield agentCalls(claim, "requestPhotos", Map.of("views", missing, "customerMessage",
              "Please send us a photo of the whole car that shows the license plate. Thank you!"));
        }
        boolean edited = results.path("forensicsFinding").asString("").contains("editing");
        yield agentCalls(claim, "decideCase", edited
            ? Map.of("proposal", "review", "recommendation",
                "Review recommended: the photos are complete, but the image forensics notes traces of editing.")
            : Map.of("proposal", "settle", "recommendation",
                "Settlement recommended: the photos are complete and the image forensics found no anomalies."));
      }
      case "requestPhotos" -> results.path("receivedPhoto").asString("").startsWith("photo")
          ? agentCalls(claim, "checkPhotos", Map.of("reason", "The customer sent a new photo."))
          : agentCalls(claim, "decideCase", Map.of("proposal", "review", "recommendation",
              "Review recommended: the customer sent no photo, the views are incomplete."));
      case "decideCase" -> agentCalls(claim, "completeScope", Map.of());
      default -> throw new IllegalStateException("unexpected result of " + last.path("activityId"));
    };
  }

  /** A step outside the instruction, set by a test with {@link #agentDeviates}. */
  private record Deviation(String after, String then) {
  }

  /** A tool the agent calls although the model has none of that name, and how many more times it does. */
  private record Invention(String tool, AtomicInteger times) {
  }

  /** The next deviation for this claim if it applies now, i.e. after this activity; it is used up. */
  private Deviation deviation(String claim, String after) {
    Queue<Deviation> queue = deviations.get(claim);
    Deviation next = queue == null ? null : queue.peek();
    return next != null && next.after().equals(after) ? queue.poll() : null;
  }

  private ObjectNode deviate(String claim, Deviation deviation) {
    if (deviation.then() == null) {
      return text("Claim " + claim + ": I see nothing more to do here.");
    }
    return agentCalls(claim, deviation.then(), switch (deviation.then()) {
      case "checkPhotos" -> Map.of("reason", "Another look at the photos.");
      case "requestPhotos" -> Map.of("views", "Overview", "customerMessage", "Please send us one more photo of the car.");
      case "decideCase" -> Map.of("proposal", "settle", "recommendation",
          "Settlement recommended: presented once more, the findings are unchanged.");
      default -> Map.of();
    });
  }

  /** The tools the assistant called in this conversation, in order. */
  private static List<String> conversationToolCalls(JsonNode messages) {
    List<String> names = new ArrayList<>();
    for (JsonNode message : messages) {
      for (JsonNode call : message.path("tool_calls")) {
        names.add(call.path("function").path("name").asString(""));
      }
    }
    return names;
  }

  /** Tool calls of the agent for this claim, in order. */
  List<String> toolCalls(String claimNumber) {
    return agentToolCalls.getOrDefault(claimNumber, List.of());
  }

  private ObjectNode agentCalls(String claim, String tool, Map<String, String> arguments) {
    agentToolCalls.computeIfAbsent(claim, c -> new CopyOnWriteArrayList<>()).add(tool);
    return toolCall("call_" + counter.get(), tool, arguments);
  }

  /** The JSON between the markers of the state block. */
  private static JsonNode scopeState(String userMessage) {
    int start = userMessage.indexOf("[AD HOC SCOPE STATE");
    int end = userMessage.indexOf("[END OF AD HOC SCOPE STATE]");
    if (start < 0 || end < 0) {
      throw new IllegalStateException("no state block in the last message");
    }
    String block = userMessage.substring(start, end);
    return JSON.readTree(block.substring(block.indexOf('{'), block.lastIndexOf('}') + 1));
  }

  private static List<String> strings(JsonNode array) {
    List<String> values = new ArrayList<>();
    for (JsonNode value : array) {
      values.add(value.asString());
    }
    return values;
  }

  // --- Helpers ---

  private static String systemPrompt(JsonNode request) {
    for (JsonNode message : request.path("messages")) {
      if ("system".equals(message.path("role").asString(""))) {
        return message.path("content").asString("");
      }
    }
    return "";
  }

  private static String claimNumber(Call call) {
    Matcher m = CLAIM.matcher(call.text());
    if (!m.find()) {
      throw new IllegalStateException("no claim number in the request");
    }
    return m.group(1) != null ? m.group(1) : m.group(2);
  }

  static ObjectNode text(String content) {
    ObjectNode message = JSON.createObjectNode().put("role", "assistant").put("content", content);
    return completion(message, "stop");
  }

  static ObjectNode toolCall(String id, String name, Map<String, String> arguments) {
    ObjectNode message = JSON.createObjectNode().put("role", "assistant");
    message.putNull("content");
    ArrayNode toolCalls = message.putArray("tool_calls");
    ObjectNode function = toolCalls.addObject().put("id", id).put("type", "function").putObject("function");
    function.put("name", name).put("arguments", JSON.writeValueAsString(arguments));
    return completion(message, "tool_calls");
  }

  private static ObjectNode completion(ObjectNode message, String finishReason) {
    ObjectNode response = JSON.createObjectNode().put("id", "chatcmpl-fake").put("object", "chat.completion")
        .put("created", 1764000000L).put("model", "fake-model");
    response.putArray("choices").addObject().put("index", 0).put("finish_reason", finishReason).set("message", message);
    response.putObject("usage").put("prompt_tokens", 10).put("completion_tokens", 10).put("total_tokens", 20);
    return response;
  }

  /** The request for the log, with the Base64 content of attachments shortened. */
  private static JsonNode withoutAttachmentData(JsonNode request) {
    String text = request.toString().replaceAll("base64,[A-Za-z0-9+/=]{40,}", "base64,...");
    return JSON.readTree(text);
  }

}
