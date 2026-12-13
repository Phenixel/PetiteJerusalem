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
 * other) and `widget_shema_medium.xml` (side by side, from four columns), with
 * the same identifiers.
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
