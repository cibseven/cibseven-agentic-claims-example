package org.cibseven.example.claims.simulation;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;

import jakarta.servlet.http.HttpServletRequest;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * Simulation of the claims system (policy and claims administration). The intake process reads a claim with its
 * report and photos from here; the process models depend on the field names.
 * <ul>
 * <li>{@code GET /api/claims-system/claims}: open claims without files</li>
 * <li>{@code GET /api/claims-system/claims/{number}}: one claim with report and photos (Base64), 404 if unknown</li>
 * </ul>
 * The list may be read by a page of another address (CORS) only from the addresses in
 * {@code example.simulation.claims-list-origins}: the control center form in the webclient of a separate CIB seven Run
 * shows it. By default no address; a claim with its files is never shared that way.
 */
@RestController
public class ClaimsSystemSimulationController {

  static final String BASE_PATH = "/api/claims-system";

  static final MediaType JSON_UTF8 = new MediaType("application", "json", StandardCharsets.UTF_8);

  private record Document(String kind, String fileName) {
  }

  private record Claim(String number, String policyHolder, String vehicle, String contractLicensePlate,
      String damageDate, String damageLocation, long receivedMinutesAgo, String description, List<Document> documents) {

    long photoCount() {
      return documents.stream().filter(d -> d.kind().equals("photo")).count();
    }
  }

  // All details are invented. The photos of S-2026-0042 go back to a real photo that was edited afterwards; the
  // pictures of S-2026-0043 are renderings of a similar car made by an image model, not photos (fixtures/SOURCES.md).
  private static final List<Claim> CLAIMS = List.of(
      new Claim("S-2026-0042", "Erika Musterfrau", "VW ID.4, white", "MA-CS 2026E", "2026-11-17",
          "Mannheim, driveway", 12,
          "While pulling out of the charging station I hit the bollard at the entrance. The front right fender and "
              + "bumper are damaged, the headlight is cracked. Photo attached.",
          List.of(new Document("report", "s42-claim-report.pdf"), new Document("photo", "s42-detail.jpg"))),
      new Claim("S-2026-0043", "Max Mustermann", "VW ID.4, white", "LB-CB 4711", "2026-11-20",
          "Ludwigsburg, residential street", 4,
          "While parking I scraped along a wall, scratches on the front right bumper. Three photos attached.",
          List.of(new Document("report", "s43-claim-report.pdf"), new Document("photo", "s43-photo1-overview.jpg"),
              new Document("photo", "s43-photo2-detail.jpg"), new Document("photo", "s43-photo3-rear-plate.jpg"))));

  private final Fixtures fixtures;

  private final Set<String> listOrigins;

  public ClaimsSystemSimulationController(Fixtures fixtures,
      @Value("${example.simulation.claims-list-origins:}") String listOrigins) {
    this.fixtures = fixtures;
    this.listOrigins = Arrays.stream(listOrigins.split(",")).map(String::trim).filter(o -> !o.isEmpty())
        .collect(Collectors.toUnmodifiableSet());
  }

  @GetMapping({BASE_PATH + "/claims", BASE_PATH + "/claims/"})
  public ResponseEntity<Object> list(@RequestHeader(value = "Origin", required = false) String origin) {
    List<Map<String, Object>> list = CLAIMS.stream().map(ClaimsSystemSimulationController::header).toList();
    if (origin != null && listOrigins.contains(origin)) {
      return ResponseEntity.status(HttpStatus.OK).cacheControl(CacheControl.noStore()).contentType(JSON_UTF8)
          .header("Access-Control-Allow-Origin", origin).header("Vary", "Origin").body(list);
    }
    return respond(HttpStatus.OK, list);
  }

  @GetMapping(BASE_PATH + "/claims/{number}")
  public ResponseEntity<Object> claim(@PathVariable String number) {
    String wanted = number.trim();
    for (Claim claim : CLAIMS) {
      if (claim.number().equals(wanted)) {
        Map<String, Object> body = header(claim);
        List<Map<String, Object>> documents = new ArrayList<>();
        for (Document document : claim.documents()) {
          Map<String, Object> entry = new LinkedHashMap<>();
          entry.put("kind", document.kind());
          entry.put("fileName", document.fileName());
          entry.put("mimeType", mimeType(document.fileName()));
          entry.put("content", Base64.getEncoder().encodeToString(fixtures.read(document.fileName())));
          documents.add(entry);
        }
        body.put("documents", documents);
        return respond(HttpStatus.OK, body);
      }
    }
    return respond(HttpStatus.NOT_FOUND, Map.of("error", "Claim " + wanted + " is not known in the claims system"));
  }

  /** Everything else below the base path: other methods and unknown paths. */
  @RequestMapping(BASE_PATH + "/**")
  public ResponseEntity<Object> other(HttpServletRequest request) {
    return "GET".equals(request.getMethod())
        ? respond(HttpStatus.NOT_FOUND, Map.of("error", "Unknown path " + request.getRequestURI()))
        : respond(HttpStatus.METHOD_NOT_ALLOWED, Map.of("error", "GET only"));
  }

  private static Map<String, Object> header(Claim claim) {
    Map<String, Object> header = new LinkedHashMap<>();
    header.put("claimNumber", claim.number());
    header.put("policyHolder", claim.policyHolder());
    header.put("vehicle", claim.vehicle());
    header.put("contractLicensePlate", claim.contractLicensePlate());
    header.put("damageDate", claim.damageDate());
    header.put("damageLocation", claim.damageLocation());
    header.put("receivedAt", Instant.now().minusSeconds(60 * claim.receivedMinutesAgo()).toString());
    header.put("description", claim.description());
    header.put("photos", claim.photoCount());
    return header;
  }

  static String mimeType(String fileName) {
    return fileName.endsWith(".pdf") ? "application/pdf" : "image/jpeg";
  }

  static ResponseEntity<Object> respond(HttpStatus status, Object body) {
    return ResponseEntity.status(status).cacheControl(CacheControl.noStore()).contentType(JSON_UTF8).body(body);
  }
}
