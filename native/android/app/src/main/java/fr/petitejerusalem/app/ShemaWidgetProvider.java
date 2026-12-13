package fr.petitejerusalem.app;

import android.content.Context;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;

/**
 * "Kriat Chéma" widget: the two limits of the morning Shema for the day,
 * according to the Magen Avraham and to the Vilna Gaon, and nothing else.
 *
 * Like "Horaires essentiels", it is a table of the day and not an
 * announcement: both times stay on screen all day, and only roll over to the
 * next day's at chkia, when the Hebrew day turns. A limit already past stays
 * written, in the secondary color instead of the accent: at a glance, the one
 * that still applies is the one in color.
 *
 * Android counterpart of iOS's ShemaWidget: same times, same choice of day,
 * same colors. Two templates, `widget_shema.xml` (the two times one above the
 * other) and `widget_shema_medium.xml` (side by side, from four columns), with
 * the same identifiers.
 *
 * The two times are the whole point of the widget, so they take the room the
 * frame has: their size is computed from the frame's height (and width, so
 * that "10:40" never gets cut), and what is left over is shared above and
 * below them. The launcher gets one rendering per size it may show the
 * widget at (`responsive`).
 */
public class ShemaWidgetProvider extends PjWidgetProvider {

    private static final int[] ROWS = {R.id.pj_shema_row1, R.id.pj_shema_row2};
    private static final int[] ROW_LABELS = {R.id.pj_shema_row1_label, R.id.pj_shema_row2_label};
    private static final int[] ROW_TIMES = {R.id.pj_shema_row1_time, R.id.pj_shema_row2_time};

    /** Padding of the frame, both sides together (`android:padding="12dp"`). */
    private static final float PADDING_DP = 24;
    /**
     * Height of the text lines around the times, in sp at the default font
     * size: title (13sp), Hebrew date (11sp) and an opinion's name (11sp).
     */
    private static final float TITLE_LINE_SP = 18;
    private static final float SMALL_LINE_SP = 15;
    /** Height of a time's line for 1dp of text (`includeFontPadding="false"`). */
    private static final float TIME_LINE = 1.2f;
    /**
     * Width of "10:40" for 1dp of text, with room to spare so that two times
     * side by side keep some air between them: the times are always five
     * characters (two-digit hours, 24 h, see formatZmanTime).
     */
    private static final float TIME_WIDTH = 3.3f;

    @Override
    protected String tickAction() {
        return "fr.petitejerusalem.app.widget.SHEMA_TICK";
    }

    @Override
    protected int alarmRequestCode() {
        return 901;
    }

    @Override
    protected int clickRequestCode() {
        return 902;
    }

    @Override
    protected String clickUrl() {
        return "https://petite-jerusalem.fr/horaires";
    }

    @Override
    protected boolean responsive() {
        return true;
    }

    /**
     * The size of the times, in dp, for a frame: as large as the height
     * leaves, once the title, the date and the names have their lines, and
     * as the width allows. 0 when the launcher gave no size: the template's
     * own size then stays.
     */
    static float timeSizeDp(Size size, boolean wide, float fontScale) {
        if (size.widthDp <= 0 || size.heightDp <= 0) return 0;
        // The lines in sp grow with the system font size; the times, sized
        // in dp, are what gives way.
        float header = (TITLE_LINE_SP + SMALL_LINE_SP) * fontScale;
        float name = SMALL_LINE_SP * fontScale;
        float byHeight;
        float byWidth;
        if (wide) {
            // One line of times, under 10dp of space.
            byHeight = (size.heightDp - PADDING_DP - header - 10 - name) / TIME_LINE;
            // Two columns, 12dp apart.
            byWidth = (size.widthDp - PADDING_DP - 12) / 2f / TIME_WIDTH;
        } else {
            // Two times one above the other, under 8dp of space, 4dp apart.
            byHeight = (size.heightDp - PADDING_DP - header - 12 - 2 * name) / (2 * TIME_LINE);
            byWidth = (size.widthDp - PADDING_DP) / TIME_WIDTH;
        }
        float fit = Math.min(byHeight, byWidth);
        // Never smaller than a legible time, never a poster either.
        return Math.max(16, Math.min(fit, wide ? 64 : 48));
    }

    @Override
    protected Rendered render(Context context, Size size) {
        int layout = size.isWide() ? R.layout.widget_shema_medium : R.layout.widget_shema;
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        views.setOnClickPendingIntent(R.id.pj_shema_root, openAppIntent(context));

        ZmanimPayload payload = ZmanimPayload.load(context);
        if (payload == null) {
            showMessage(views, context.getString(R.string.pj_widget_shema_label),
                context.getString(R.string.pj_widget_open_app));
            return new Rendered(views, 0);
        }
        String title = payload.shemaTitle != null
            ? payload.shemaTitle
            : context.getString(R.string.pj_widget_shema_label);

        long now = System.currentTimeMillis();
        // The first Hebrew day not already closed: the present one, or the
        // next if the payload starts later.
        for (ZmanimPayload.Day day : payload.days) {
            if (day.until <= now) continue;
            ZmanimPayload.Line[] limits = payload.shema(day);
            if (limits[0] == null && limits[1] == null) continue;

            views.setTextViewText(R.id.pj_shema_title, title);
            views.setTextViewText(R.id.pj_shema_hebrew_date, day.hebrewDate);
            views.setTextViewText(R.id.pj_shema_place, payload.place);
            views.setViewVisibility(R.id.pj_shema_message, View.GONE);

            // Payloads written before the short names: the full label of the
            // time ("Fin du Chéma (Maguen Avraham)") still says which it is.
            String[] names = {payload.shemaMga, payload.shemaGra};
            int accent = parseAccent(payload.accent);
            int passed = color(context, R.color.pj_widget_text_secondary);
            float timeSize = timeSizeDp(size, size.isWide(),
                context.getResources().getConfiguration().fontScale);
            long tickAt = day.until + 1000;
            for (int i = 0; i < ROWS.length; i++) {
                ZmanimPayload.Line line = limits[i];
                if (line == null) {
                    views.setViewVisibility(ROWS[i], View.INVISIBLE);
                    continue;
                }
                views.setViewVisibility(ROWS[i], View.VISIBLE);
                views.setTextViewText(ROW_LABELS[i], names[i] != null ? names[i] : line.label);
                views.setTextViewText(ROW_TIMES[i], line.time);
                if (timeSize > 0) {
                    views.setTextViewTextSize(ROW_TIMES[i], TypedValue.COMPLEX_UNIT_DIP, timeSize);
                }
                boolean past = line.epoch <= now;
                views.setTextColor(ROW_TIMES[i], past ? passed : accent);
                // Redrawn when a limit passes, to take its color away.
                if (!past) tickAt = Math.min(tickAt, line.epoch + 1000);
            }
            return new Rendered(views, tickAt);
        }

        // Window exhausted, or a payload from before v2, which carries no days.
        showMessage(views, title, payload.stale);
        return new Rendered(views, 0);
    }

    /** The fallback: the title and a message, without a day or times. */
    private void showMessage(RemoteViews views, String title, String message) {
        views.setTextViewText(R.id.pj_shema_title, title);
        views.setTextViewText(R.id.pj_shema_hebrew_date, "");
        views.setTextViewText(R.id.pj_shema_place, "");
        for (int row : ROWS) views.setViewVisibility(row, View.GONE);
        views.setViewVisibility(R.id.pj_shema_message, View.VISIBLE);
        views.setTextViewText(R.id.pj_shema_message, message);
    }
}
