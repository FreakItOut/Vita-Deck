/* Host-Test: parst echte Brücken-Antworten mit demselben C-Code wie die Vita-App. */

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "app.h"
#include "json.h"
#include "parse.h"

static int failures = 0;
static int checks = 0;

#define CHECK(condition, message) do { \
    checks++; \
    if (!(condition)) { \
        failures++; \
        printf("  FAIL  %s (%s:%d)\n", message, __FILE__, __LINE__); \
    } else { \
        printf("  OK    %s\n", message); \
    } \
} while (0)

static char *read_file(const char *path) {
    FILE *file = fopen(path, "rb");
    if (!file) return NULL;
    fseek(file, 0, SEEK_END);
    long size = ftell(file);
    fseek(file, 0, SEEK_SET);
    if (size < 0) {
        fclose(file);
        return NULL;
    }
    char *buffer = (char *)malloc((size_t)size + 1);
    if (!buffer) {
        fclose(file);
        return NULL;
    }
    size_t read = fread(buffer, 1, (size_t)size, file);
    fclose(file);
    buffer[read] = '\0';
    return buffer;
}

static int find_view(const VdStatus *status, const char *key) {
    for (int i = 0; i < status->view_count; i++) {
        if (strcmp(status->views[i].key, key) == 0) return i;
    }
    return -1;
}

static const char *find_badge(const VdStatus *status, const char *id) {
    for (int i = 0; i < status->badge_count; i++) {
        if (strcmp(status->badges[i].id, id) == 0) return status->badges[i].value;
    }
    return NULL;
}

int main(int argc, char **argv) {
    if (argc < 3) {
        printf("Aufruf: %s config.json status.json\n", argv[0]);
        return 2;
    }

    JsonDoc doc;
    if (!json_doc_init(&doc, 20000)) {
        printf("Token-Speicher konnte nicht angelegt werden.\n");
        return 2;
    }

    char *config_text = read_file(argv[1]);
    char *status_text = read_file(argv[2]);
    if (!config_text || !status_text) {
        printf("Testdateien nicht lesbar.\n");
        return 2;
    }

    printf("\nVita Deck – Host-Parser-Test\n\nKonfiguration:\n");
    VdConfig config;
    CHECK(vd_parse_config(config_text, &doc, &config) == 1, "Konfiguration wird geparst");
    CHECK(strcmp(config.title, "Vita Deck") == 0, "Titel");
    CHECK(config.page_count == 6, "Sechs Seiten");
    CHECK(strcmp(config.pages[0].name, "Übersicht") == 0, "Seitenname mit Umlaut");
    CHECK(config.refresh_seconds == 12, "Refresh-Intervall");
    CHECK(config.low_power == 1, "Akkuschonmodus");
    CHECK(strcmp(config.pages[0].buttons[0].label, "Poststelle") == 0, "Tastenlabel");
    CHECK(strcmp(config.pages[0].buttons[0].icon, "postmaster") == 0, "Icon-Key");
    CHECK(strcmp(config.pages[0].buttons[0].op, "stat") == 0, "Aktion stat");
    CHECK(strcmp(config.pages[0].buttons[0].target, "summary") == 0, "Ziel summary");
    CHECK(config.pages[0].buttons[0].wide == 1, "2x1-Breite");
    CHECK(config.pages[0].buttons[1].span == 2 && config.pages[0].buttons[1].rows == 2, "2x2-Groesse");
    CHECK(config.pages[0].buttons[0].color.r == 243 && config.pages[0].buttons[0].color.g == 198, "Tastenfarbe");
    CHECK(config.pages[0].buttons[0].confirm == 0, "Keine Bestätigung");
    CHECK(strcmp(config.pages[1].buttons[0].op, "collect-postmaster") == 0, "Aktion Poststelle");
    CHECK(config.pages[1].buttons[0].confirm == 1, "Bestätigung aktiv");
    CHECK(strcmp(config.pages[1].buttons[1].badge_mode, "auto") == 0, "Badge-Modus");
    CHECK(strcmp(config.pages[5].buttons[6].op, "loadout-missing") == 0, "Aktion Loadout ergänzen");
    CHECK(strcmp(config.pages[4].buttons[0].op, "checklist-toggle") == 0, "Aktion Checkliste umschalten");
    CHECK(strcmp(config.pages[4].buttons[6].op, "loadout-detail") == 0, "Aktion Loadout-Details");
    CHECK(config.hash[0] != '\0', "Config-Hash vorhanden");

    printf("\nLive-Status:\n");
    VdStatus status;
    CHECK(vd_parse_status(status_text, &doc, &status) == 1, "Status wird geparst");
    CHECK(status.online == 1, "Online-Flag");
    CHECK(strcmp(status.player, "FreakItOut#4812") == 0, "Spielername");
    const char *postmaster = find_badge(&status, "b_postmaster");
    const char *vault = find_badge(&status, "b_vault");
    CHECK(postmaster && strcmp(postmaster, "7") == 0, "Badge Poststelle = 7");
    CHECK(vault && strcmp(vault, "1042") == 0, "Badge Tresor = 1042");
    CHECK(status.chip_count == 4, "Vier Footer-Chips");
    CHECK(status.view_count >= 13, "Mindestens 13 Detailansichten");
    int summary = find_view(&status, "summary");
    CHECK(summary >= 0, "View summary vorhanden");
    if (summary >= 0) {
        CHECK(status.views[summary].row_count >= 8, "Summary-Zeilen");
        CHECK(strlen(status.views[summary].sub) > 0, "Summary-Untertitel");
        int found_postmaster_row = 0;
        for (int i = 0; i < status.views[summary].row_count; i++) {
            if (strcmp(status.views[summary].rows[i].label, "Poststelle") == 0 &&
                strcmp(status.views[summary].rows[i].value, "7") == 0) {
                found_postmaster_row = 1;
            }
        }
        CHECK(found_postmaster_row, "Summary-Zeile Poststelle");
    }
    int xur = find_view(&status, "xur");
    CHECK(xur >= 0, "View xur vorhanden");
    if (xur >= 0) {
        CHECK(status.views[xur].row_count >= 5, "Xûr-Angebote");
    }
    int priorities = find_view(&status, "priorities");
    CHECK(priorities >= 0, "View priorities vorhanden");
    if (priorities >= 0) {
        CHECK(status.views[priorities].row_count >= 2, "Prioritäten-Zeilen");
    }
    int actions = find_view(&status, "actions");
    CHECK(actions >= 0, "View actions vorhanden");
    int checklist = find_view(&status, "checklist");
    CHECK(checklist >= 0, "View checklist vorhanden");
    if (checklist >= 0) {
        CHECK(status.views[checklist].row_count >= 4, "Checklisten-Zeilen");
    }
    int materials = find_view(&status, "materials");
    CHECK(materials >= 0, "View materials vorhanden");
    if (materials >= 0) {
        CHECK(status.views[materials].row_count >= 4, "Material-Zeilen");
    }
    int postmasterView = find_view(&status, "postmaster");
    CHECK(postmasterView >= 0, "View postmaster vorhanden");
    if (postmasterView >= 0) {
        CHECK(status.views[postmasterView].row_count >= 4, "Postfach-Zeilen");
    }
    int activities = find_view(&status, "activities");
    CHECK(activities >= 0, "View activities vorhanden");
    if (activities >= 0) {
        CHECK(status.views[activities].row_count >= 3, "Aktivitäts-Zeilen");
    }
    int nightfall = find_view(&status, "nightfall");
    CHECK(nightfall >= 0, "View nightfall vorhanden");
    if (nightfall >= 0) {
        CHECK(status.views[nightfall].row_count >= 3, "Nightfall-Zeilen");
    }
    int season = find_view(&status, "season");
    CHECK(season >= 0, "View season vorhanden");
    if (season >= 0) {
        CHECK(status.views[season].row_count >= 5, "Saison-Zeilen");
    }
    int crafting = find_view(&status, "crafting");
    CHECK(crafting >= 0, "View crafting vorhanden");
    if (crafting >= 0) {
        CHECK(status.views[crafting].row_count >= 3, "Crafting-Zeilen");
    }
    int version = find_view(&status, "version");
    CHECK(version >= 0, "View version vorhanden");
    if (version >= 0) {
        CHECK(status.views[version].row_count >= 5, "API-Status-Zeilen");
    }
    int commands = find_view(&status, "commands");
    CHECK(commands >= 0, "View commands vorhanden");
    if (commands >= 0) {
        CHECK(status.views[commands].row_count >= 5, "Befehls-Zeilen");
    }
    int loadoutDetail = find_view(&status, "loadout:lo_solar_titan");
    CHECK(loadoutDetail >= 0, "View Loadout-Details vorhanden");
    if (loadoutDetail >= 0) {
        CHECK(strcmp(status.views[loadoutDetail].title, "Solar Titan · Raid") == 0, "Loadout-Titel");
        int found_item = 0;
        for (int i = 0; i < status.views[loadoutDetail].row_count; i++) {
            if (strcmp(status.views[loadoutDetail].rows[i].label, "Conditional Finality") == 0) {
                found_item = 1;
            }
        }
        CHECK(found_item, "Loadout-Item");
    }
    CHECK(status.error[0] == '\0', "Kein Fehlertext bei Online-Status");
    CHECK(status.config_hash[0] != '\0', "Status enthält Config-Hash");
    CHECK(strcmp(status.config_hash, config.hash) == 0, "Config-Hashes stimmen überein");

    free(config_text);
    free(status_text);
    json_doc_free(&doc);

    printf("\n%d Prüfungen, %d Fehler.\n\n", checks, failures);
    return failures == 0 ? 0 : 1;
}
