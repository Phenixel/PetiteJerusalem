package fr.petitejerusalem.app;

import android.content.Context;
import android.graphics.Typeface;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.view.View;
import android.widget.RemoteViews;
import java.util.List;

/**
 * The "Horaires" (Times) widget: the Hebrew day and the next zman for the
 * user's location, the ones after it, the paracha of the week and ta'hanoun.
 *
 * Everything comes from the JSON payload the app pushes (a week of times and
 * Hebrew days, labels AND times already localized and formatted, see
 * src/services/widgetPayloads.ts): the widget computes and formats nothing,
 * it picks the first time still to come and the day covering the present
 * instant, then asks to be redrawn at the next zman. Past the embedded
 * window, it invites the user to reopen the app.
 *
 * The featured time carries the accent of the user's theme, like the "next
 * time" card of the Horaires page; the following times take the room the
 * next one leaves rather than leave it empty: below it in the small size,
 * beside it from four columns, like iOS's .systemMedium.
 *
 * The frame's size decides the rest (`responsive`), in two layers. The
 * next time sits in a box that takes whatever height the other lines leave,
 * and Android sizes its text to that box (`autoSizeTextType` in the
 * templates): it can neither overflow nor be cut, even when the launcher
 * announces a frame larger than the one it draws (several do). The provider
 * only decides WHICH lines the frame holds besides it (`fit`): the header,
 * the paracha and ta'hanoun, the following times, a second line for the
 * label, in that order of importance; a short frame drops the last ones
 * first rather than squeeze the time.
 */
public class HorairesWidgetProvider extends PjWidgetProvider {

    /** Les trois lignes d'horaires suivants, dans les deux gabarits. */
    private static final int[] ROWS = {
        R.id.pj_horaires_next, R.id.pj_horaires_next2, R.id.pj_horaires_next3,
    };
    private static final int[] ROW_LABELS = {
        R.id.pj_horaires_next_label, R.id.pj_horaires_next2_label, R.id.pj_horaires_next3_label,
    };
    private static final int[] ROW_TIMES = {
        R.id.pj_horaires_next_time, R.id.pj_horaires_next2_time, R.id.pj_horaires_next3_time,
    };

    @Override
    protected String tickAction() {
        return "fr.petitejerusalem.app.widget.HORAIRES_TICK";
    }

    @Override
    protected int alarmRequestCode() {
        return 101;
    }

    @Override
    protected int clickRequestCode() {
        return 102;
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
     * Height of a text line, in dp per sp of text at the default font size:
     * a line with its font padding is about 1.33 times its size, and the
     * fallback font of Hebrew text sets it a little higher.
     */
    private static final float LINE = 1.4f;
    /**
     * The box the next time needs at the least (20sp) and at ease (30sp): a
     * line of digits is about 1.33 times their size.
     */
    private static final float TIME_MIN_SP = 20;
    private static final float TIME_EASY_SP = 30;
    private static final float TIME_LINE = 1.33f;

    /** What a frame holds besides the next time. */
    static final class Fit {
        final boolean header;
        final int labelLines;
        final boolean day;
        final int following;

        Fit(boolean header, int labelLines, boolean day, int following) {
            this.header = header;
            this.labelLines = labelLines;
            this.day = day;
            this.following = following;
        }
    }

    /**
     * The lines a frame holds besides the next time, given the lines of the
     * day it will show (`dayLines`: the paracha or the holiday, larger, and
     * ta'hanoun, each when present). The time keeps at least the room of a
     * 20sp line; then come, while the height lasts: the header (Hebrew date
     * and place), the day's lines, a first following time, a second line
     * for the label ("Fin de la Amida (Maguen Avraham)" names its opinion at
     * the end), and the other following times, as long as the time keeps the
     * room of 30sp. The wide size has its following times in a column of
     * their own: as many as its height holds.
     */
    static Fit fit(Size size, boolean wide, float fontScale, float dayLinesDp) {
        if (size.widthDp <= 0 || size.heightDp <= 0) {
            return new Fit(true, 2, true, wide ? ROWS.length : 1);
        }
        float header = 12 * LINE * fontScale;
        float labelLine = 13 * LINE * fontScale;
        float row = 4 + 12 * LINE * fontScale;
        float timeMin = TIME_MIN_SP * TIME_LINE * fontScale;
        float timeEasy = TIME_EASY_SP * TIME_LINE * fontScale;
        // 14dp of padding at the top and at the bottom, 6dp above the label.
        float height = size.heightDp - 28 - 6;
        // What is left once the label's first line and the smallest time are in.
        float left = height - labelLine - timeMin;

        boolean showHeader = left >= header;
        if (showHeader) left -= header;
        boolean showDay = dayLinesDp > 0 && left >= dayLinesDp;
        if (showDay) left -= dayLinesDp;

        if (wide) {
            int labelLines = left >= labelLine ? 2 : 1;
            // The column beside the time has the height of the time's column.
            float column = height - (showHeader ? header : 0) - (showDay ? dayLinesDp : 0);
            int following = (int) clamp((float) Math.floor((column + 4) / row), 0, ROWS.length);
            return new Fit(showHeader, labelLines, showDay, following);
        }

        int following = 0;
        int labelLines = 1;
        if (left >= row) {
            following = 1;
            left -= row;
        }
        if (left >= labelLine) {
            labelLines = 2;
            left -= labelLine;
        }
        while (following > 0 && following < ROWS.length && left - row >= timeEasy - timeMin) {
            following++;
            left -= row;
        }
        return new Fit(showHeader, labelLines, showDay, following);
    }

    /**
     * The height of the day's lines under the times: 6dp above them, the
     * paracha (11sp) or the holiday (1.6 times as large), ta'hanoun under
     * it (11sp, 1dp above). 0 when the day has none of them.
     */
    static float dayLinesDp(ZmanimPayload.Day day, float fontScale) {
        if (day == null) return 0;
        boolean festival = day.festival != null && !day.festival.isEmpty();
        boolean parasha = festival || (day.parasha != null && !day.parasha.isEmpty());
        boolean tachanun = day.tachanun != null && !day.tachanun.isEmpty();
        if (!parasha && !tachanun) return 0;
        float lines = 6;
        if (parasha) lines += (festival ? 11 * 1.6f : 11) * LINE * fontScale;
        if (tachanun) lines += 1 + 11 * LINE * fontScale;
        return lines;
    }

    @Override
    protected Rendered render(Context context, Size size) {
        int layout = size.isWide() ? R.layout.widget_horaires_medium : R.layout.widget_horaires;
        RemoteViews views = new RemoteViews(context.getPackageName(), layout);
        views.setOnClickPendingIntent(R.id.pj_horaires_root, openAppIntent(context));

        ZmanimPayload payload = ZmanimPayload.load(context);
        if (payload == null) {
            // Payload absent (widget posé avant le premier lancement) ou illisible.
            showMessage(views, context.getString(R.string.pj_widget_open_app));
            return new Rendered(views, 0);
        }

        long now = System.currentTimeMillis();
        views.setTextViewText(R.id.pj_horaires_place, payload.place);
        ZmanimPayload.Day day = payload.dayCovering(now);
        showDay(views, day, parseAccent(payload.accent));

        ZmanimPayload.Line next = payload.next(now);
        if (next == null) {
            // Fenêtre d'une semaine épuisée : l'app n'a pas été rouverte.
            showMessage(views, payload.stale);
            return new Rendered(views, 0);
        }

        views.setViewVisibility(R.id.pj_horaires_time, View.VISIBLE);
        views.setTextViewText(R.id.pj_horaires_label, next.label);
        views.setTextViewText(R.id.pj_horaires_time, next.time);
        views.setTextColor(R.id.pj_horaires_time, parseAccent(payload.accent));
        // The lines the frame holds besides the time, which takes the rest.
        float fontScale = fontScale(context);
        Fit fit = fit(size, size.isWide(), fontScale, dayLinesDp(day, fontScale));
        views.setViewVisibility(R.id.pj_horaires_header, fit.header ? View.VISIBLE : View.GONE);
        views.setInt(R.id.pj_horaires_label, "setMaxLines", fit.labelLines);
        if (!fit.day) {
            views.setViewVisibility(R.id.pj_horaires_parasha, View.GONE);
            views.setViewVisibility(R.id.pj_horaires_tachanun, View.GONE);
        }
        showFollowing(views, payload.following(now, fit.following));
        return new Rendered(views, payload.refreshAt(now));
    }

    /** Les horaires d'après le prochain ; les lignes en trop disparaissent. */
    private void showFollowing(RemoteViews views, List<ZmanimPayload.Line> following) {
        for (int i = 0; i < ROWS.length; i++) {
            if (i >= following.size()) {
                views.setViewVisibility(ROWS[i], View.GONE);
                continue;
            }
            views.setViewVisibility(ROWS[i], View.VISIBLE);
            views.setTextViewText(ROW_LABELS[i], following.get(i).label);
            views.setTextViewText(ROW_TIMES[i], following.get(i).time);
        }
    }

    /**
     * Le jour hébraïque qui couvre l'instant courant : sa date, la paracha de
     * la semaine et le tahanoun. Absent d'un payload d'avant la v2, les
     * lignes restent alors simplement masquées.
     *
     * Une fête (le jour même, son 'Hol haMoed, ou la prochaine d'ici au
     * Chabbat) prend la ligne de la paracha, en grand, en gras et à l'accent :
     * c'est ce que la semaine a de plus marquant. Ces semaines-là n'ont de
     * toute façon pas de paracha à annoncer.
     */
    private void showDay(RemoteViews views, ZmanimPayload.Day day, int accent) {
        views.setTextViewText(
            R.id.pj_horaires_hebrew_date, day == null ? "" : day.hebrewDate);
        String festival = day == null ? null : day.festival;
        if (festival != null && !festival.isEmpty()) {
            views.setViewVisibility(R.id.pj_horaires_parasha, View.VISIBLE);
            views.setTextViewText(R.id.pj_horaires_parasha, featured(festival, accent));
        } else {
            setOptional(views, R.id.pj_horaires_parasha, day == null ? null : day.parasha);
        }

        String tachanun = day == null ? null : day.tachanun;
        setOptional(views, R.id.pj_horaires_tachanun, tachanun);
        // Les jours sans tahanoun sont ceux qu'il faut repérer d'un coup d'oeil.
        if (tachanun != null && day.tachanunStrong) {
            views.setTextViewText(R.id.pj_horaires_tachanun, bold(tachanun));
        }
    }

    /** La fête : 1,6 fois la taille de la ligne, en gras, à l'accent du thème. */
    private CharSequence featured(String text, int accent) {
        SpannableString spanned = new SpannableString(text);
        int end = text.length();
        spanned.setSpan(new RelativeSizeSpan(1.6f), 0, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        spanned.setSpan(new StyleSpan(Typeface.BOLD), 0, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        spanned.setSpan(new ForegroundColorSpan(accent), 0, end, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
        return spanned;
    }

    private CharSequence bold(String text) {
        SpannableString spanned = new SpannableString(text);
        spanned.setSpan(new StyleSpan(Typeface.BOLD), 0, text.length(), 0);
        return spanned;
    }

    /** Une ligne facultative : affichée si elle porte un texte, masquée sinon. */
    private void setOptional(RemoteViews views, int viewId, String text) {
        if (text == null || text.isEmpty()) {
            views.setViewVisibility(viewId, View.GONE);
            return;
        }
        views.setViewVisibility(viewId, View.VISIBLE);
        views.setTextViewText(viewId, text);
    }

    /**
     * Le repli : un message à la place de l'horaire. Les lignes du jour sont
     * masquées, qu'elles n'aient jamais été remplies (payload absent : elles
     * garderaient la visibilité du gabarit, deux lignes vides sous le message)
     * ou qu'elles portent encore le jour d'avant (payload illisible en cours
     * de lecture).
     */
    private void showMessage(RemoteViews views, String message) {
        views.setTextViewText(R.id.pj_horaires_label, message);
        views.setViewVisibility(R.id.pj_horaires_time, View.GONE);
        for (int row : ROWS) views.setViewVisibility(row, View.GONE);
        views.setViewVisibility(R.id.pj_horaires_parasha, View.GONE);
        views.setViewVisibility(R.id.pj_horaires_tachanun, View.GONE);
    }
}
