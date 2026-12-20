package fr.petitejerusalem.app;

import android.content.Context;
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
 * other) and `widget_shema_medium.xml` (side by side, from four columns, or
 * below when that gives the times more room: `sideBySide`), with the same
 * identifiers.
 *
 * The two times are the whole point of the widget, so they take the room the
 * frame has: each row takes half the height under the header, and each time
 * sizes its text to what its row leaves under the name, in height and in
 * width (`autoSizeTextType` in the templates). Android measures the frame it
 * really draws, so the times are never cut, even when the launcher announced
 * a larger one. The launcher gets one rendering per size it may show the
 * widget at (`responsive`), for the choice of template.
 */
public class ShemaWidgetProvider extends PjWidgetProvider {

    private static final int[] ROWS = {R.id.pj_shema_row1, R.id.pj_shema_row2};
    private static final int[] ROW_LABELS = {R.id.pj_shema_row1_label, R.id.pj_shema_row2_label};
    private static final int[] ROW_TIMES = {R.id.pj_shema_row1_time, R.id.pj_shema_row2_time};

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

    /** Height of a text line, in dp per sp: about 1.4 times its size. */
    private static final float LINE = 1.4f;
    /** Height of a time's line per sp of text, without its font padding. */
    private static final float TIME_LINE = 1.2f;
    /** Width of "10:40" per sp of bold text, with a little to spare. */
    private static final float TIME_WIDTH = 2.9f;

    /**
     * True when the two times go side by side: from four columns, where the
     * width is there for them, and below that whenever side by side gives
     * them a larger size than one above the other (a short frame, such as a
     * two-by-two of 110dp, would leave each stacked time a sliver of
     * height). Both counted with the header (title 13sp, date 11sp), 12dp of
     * padding top and bottom, and an opinion's name (11sp) above each time.
     */
    static boolean sideBySide(Size size, float fontScale) {
        if (size.isWide()) return true;
        if (size.widthDp <= 0 || size.heightDp <= 0) return false;
        float width = size.widthDp - 24;
        float height = size.heightDp - 24 - (13 + 11) * LINE * fontScale;
        float name = 11 * LINE * fontScale;
        // One above the other: 8dp above them, 4dp between them.
        float stacked = Math.min((height - 12 - 2 * name) / 2 / TIME_LINE, width / TIME_WIDTH);
        // Side by side: 10dp above them, 12dp between them.
        float beside = Math.min((height - 10 - name) / TIME_LINE, (width - 12) / 2 / TIME_WIDTH);
        return beside > stacked;
    }

    /**
     * True when the frame holds the line of the Hebrew date and the place
     * with times of at least 18sp under it. Shorter (a two-by-two of 110dp
     * at a large system font), the line gives its height to the times: they
     * are what the widget is for.
     */
    static boolean showsSubtitle(Size size, float fontScale, boolean sideBySide) {
        if (size.heightDp <= 0) return true;
        float names = (sideBySide ? 1 : 2) * (11 * LINE + 18 * TIME_LINE);
        float needed = 24 + (sideBySide ? 10 : 12) + ((13 + 11) * LINE + names) * fontScale;
        return size.heightDp >= needed;
    }

    @Override
    protected Rendered render(Context context, Size size) {
        float fontScale = fontScale(context);
        boolean sideBySide = sideBySide(size, fontScale);
        int layout = sideBySide ? R.layout.widget_shema_medium : R.layout.widget_shema;
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        views.setViewVisibility(R.id.pj_shema_subtitle,
            showsSubtitle(size, fontScale, sideBySide) ? View.VISIBLE : View.GONE);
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
            views.setViewVisibility(R.id.pj_shema_times, View.VISIBLE);
            long tickAt = day.until + 1000;
            for (int i = 0; i < ROWS.length; i++) {
                ZmanimPayload.Line line = limits[i];
                if (line == null) {
                    views.setViewVisibility(ROWS[i], View.INVISIBLE);
                    continue;
                }
                views.setViewVisibility(ROWS[i], View.VISIBLE);
                views.setTextViewText(ROW_LABELS[i], names[i] != null ? names[i] : line.label);
                // The template sizes the time to its row (autoSize).
                views.setTextViewText(ROW_TIMES[i], line.time);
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
        // The block of the times goes with them: it would take the height.
        views.setViewVisibility(R.id.pj_shema_times, View.GONE);
        views.setViewVisibility(R.id.pj_shema_message, View.VISIBLE);
        views.setTextViewText(R.id.pj_shema_message, message);
    }
}
