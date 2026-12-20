package fr.petitejerusalem.app;

import android.content.Context;
import android.os.Build;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.util.List;

/**
 * Widget « Horaires essentiels » : les quatre horaires du jour que l'on
 * vérifie le plus souvent, et rien d'autre. Les deux limites du matin, puis
 * les deux repères du soir.
 *
 * À la différence du widget « Horaires », qui annonce le PROCHAIN zman et se
 * replanifie à chacun, celui-ci est un tableau du jour : ses quatre lignes ne
 * changent qu'à la chkia, quand le jour hébraïque tourne. Passée la limite du
 * Chéma, elle reste affichée, c'est bien son heure d'aujourd'hui que l'on
 * vient lire.
 *
 * Pendant Android de l'EssentialsWidget d'iOS : mêmes horaires, même choix du
 * jour, même tableau.
 *
 * The four rows share the whole height under the header (each one weighs
 * 1 in `pj_essentials_body`), and the frame decides the rest: a taller
 * widget gets larger times, and labels on two lines rather than cut short
 * ("Fin du Chéma (Gaon de Vilna)" says which opinion only in full), instead
 * of an empty band at the bottom. The labels keep their size: grown, they
 * would lose the end that names the opinion.
 *
 * The provider gives each time the width of the size it would like
 * (`fit`); the time then sizes its text to that width and to the height of
 * its row (`autoSizeTextType` in the template). The height is the one
 * Android really draws, so a launcher that announces a larger frame than it
 * shows (several do) gets smaller times, not cut ones.
 */
public class EssentialsWidgetProvider extends PjWidgetProvider {

    private static final int[] ROWS = {
        R.id.pj_essentials_row1, R.id.pj_essentials_row2,
        R.id.pj_essentials_row3, R.id.pj_essentials_row4,
    };
    private static final int[] ROW_LABELS = {
        R.id.pj_essentials_row1_label, R.id.pj_essentials_row2_label,
        R.id.pj_essentials_row3_label, R.id.pj_essentials_row4_label,
    };
    private static final int[] ROW_TIMES = {
        R.id.pj_essentials_row1_time, R.id.pj_essentials_row2_time,
        R.id.pj_essentials_row3_time, R.id.pj_essentials_row4_time,
    };

    @Override
    protected String tickAction() {
        return "fr.petitejerusalem.app.widget.ESSENTIALS_TICK";
    }

    @Override
    protected int alarmRequestCode() {
        return 301;
    }

    @Override
    protected int clickRequestCode() {
        return 302;
    }

    @Override
    protected String clickUrl() {
        return "https://petite-jerusalem.fr/horaires";
    }

    /**
     * Width of "10:40" for 1dp of bold text, with a little to spare: the
     * times are always five characters (two-digit hours, 24 h).
     */
    private static final float TIME_WIDTH = 2.9f;

    @Override
    protected boolean responsive() {
        return true;
    }

    /**
     * What a frame gives each row: the size of the time, and lines for the
     * label; and whether it holds the header (Hebrew date and place).
     */
    static final class Fit {
        final float timeDp;
        final int labelLines;
        final boolean header;

        Fit(float timeDp, int labelLines, boolean header) {
            this.timeDp = timeDp;
            this.labelLines = labelLines;
            this.header = header;
        }
    }

    /**
     * The fit of a row for a frame. The height of a row is what the frame
     * leaves under the header, shared by four. Null when the launcher gave
     * no size: the template's sizes then stay.
     */
    static Fit fit(Size size, boolean wide, float fontScale, boolean hebrew) {
        if (size.widthDp <= 0 || size.heightDp <= 0) return null;
        // 14dp of padding on each side, a 16sp header line, 8dp under it.
        float row = (size.heightDp - 28 - 16 * fontScale - 8) / ROWS.length;
        // A row must hold a line of its label: 12sp, about 1.17 times that
        // without font padding, 1.55 in Hebrew, whose fallback font sets
        // taller lines. In a frame too short for the four of them (110dp in
        // Hebrew, or at a large system font), the header gives up its line,
        // and the 8dp under it.
        boolean header = row >= 12 * (hebrew ? 1.55f : 1.17f) * fontScale;
        if (!header) row = (size.heightDp - 28) / ROWS.length;
        // Never below the template's 12sp at the user's font size.
        float floor = 12 * fontScale;
        float time = clamp(row / 1.5f, floor, Math.max(floor, wide ? 24 : 20));
        // A label line (12sp) takes about 16sp; two fit when the row has them.
        int lines = row >= 2 * 16 * fontScale + 2 ? 2 : 1;
        return new Fit(time, lines, header);
    }

    @Override
    protected Rendered render(Context context, Size size) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_essentials);
        views.setOnClickPendingIntent(R.id.pj_essentials_root, openAppIntent(context));

        ZmanimPayload payload = ZmanimPayload.load(context);
        if (payload == null) {
            showMessage(views, context.getString(R.string.pj_widget_open_app));
            return new Rendered(views, 0);
        }

        long now = System.currentTimeMillis();
        // Le premier jour hébraïque qui ne soit pas déjà refermé : celui d'à
        // présent, ou le suivant si le payload commence plus tard.
        for (ZmanimPayload.Day day : payload.days) {
            if (day.until <= now) continue;
            List<ZmanimPayload.Line> lines = payload.essentials(day);
            if (lines.isEmpty()) continue;
            views.setTextViewText(R.id.pj_essentials_hebrew_date, day.hebrewDate);
            views.setTextViewText(R.id.pj_essentials_place, payload.place);
            views.setViewVisibility(R.id.pj_essentials_message, View.GONE);
            int accent = parseAccent(payload.accent);
            Fit fit = fit(size, size.isWide(), fontScale(context), hebrew(lines));
            boolean header = fit == null || fit.header;
            views.setViewVisibility(R.id.pj_essentials_header, header ? View.VISIBLE : View.GONE);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                views.setViewLayoutMargin(R.id.pj_essentials_body,
                    RemoteViews.MARGIN_TOP, header ? 8 : 0, TypedValue.COMPLEX_UNIT_DIP);
            }
            for (int i = 0; i < ROWS.length; i++) {
                if (i >= lines.size()) {
                    views.setViewVisibility(ROWS[i], View.GONE);
                    continue;
                }
                views.setViewVisibility(ROWS[i], View.VISIBLE);
                views.setTextViewText(ROW_LABELS[i], lines.get(i).label);
                views.setTextViewText(ROW_TIMES[i], lines.get(i).time);
                views.setTextColor(ROW_TIMES[i], accent);
                if (fit != null) {
                    // The box of the time, wide enough for "10:40" at the
                    // size the row allows; its height is the row's.
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        views.setViewLayoutWidth(ROW_TIMES[i], fit.timeDp * TIME_WIDTH,
                            TypedValue.COMPLEX_UNIT_DIP);
                    }
                    views.setInt(ROW_LABELS[i], "setMaxLines", fit.labelLines);
                }
            }
            // Le tableau tourne à la chkia, qui ferme la fenêtre du jour.
            return new Rendered(views, day.until + 1000);
        }

        // Fenêtre épuisée, ou payload d'avant la v2, qui ne porte pas de jours.
        showMessage(views, payload.stale);
        return new Rendered(views, 0);
    }

    /** True when a label is written in Hebrew (the payload is localized). */
    static boolean hebrew(List<ZmanimPayload.Line> lines) {
        for (ZmanimPayload.Line line : lines) {
            for (int i = 0; i < line.label.length(); i++) {
                char c = line.label.charAt(i);
                if (c >= '\u0590' && c <= '\u05FF') return true;
            }
        }
        return false;
    }

    /** Le repli : un message seul, sans jour ni tableau. */
    private void showMessage(RemoteViews views, String message) {
        views.setTextViewText(R.id.pj_essentials_hebrew_date, "");
        views.setTextViewText(R.id.pj_essentials_place, "");
        for (int row : ROWS) views.setViewVisibility(row, View.GONE);
        views.setViewVisibility(R.id.pj_essentials_message, View.VISIBLE);
        views.setTextViewText(R.id.pj_essentials_message, message);
    }
}
