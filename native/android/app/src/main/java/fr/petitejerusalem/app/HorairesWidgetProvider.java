package fr.petitejerusalem.app;

import android.content.Context;
import android.graphics.Typeface;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.ForegroundColorSpan;
import android.text.style.RelativeSizeSpan;
import android.text.style.StyleSpan;
import android.util.TypedValue;
import android.view.View;
import android.widget.RemoteViews;
import java.util.List;

/**
 * Widget « Horaires » : le jour hébraïque et le prochain zman du lieu de
 * l'utilisateur, ceux d'après, la paracha de la semaine et le tahanoun.
 *
 * Tout vient du payload JSON poussé par l'app (une semaine d'horaires et de
 * jours hébraïques, libellés ET heures déjà localisés/formatés, voir
 * src/services/widgetPayloads.ts) : le widget ne calcule ni ne formate rien,
 * il choisit le premier horaire à venir et le jour qui couvre l'instant
 * courant, puis demande à se redessiner au prochain zman. Passé la fenêtre
 * embarquée, il invite à rouvrir l'app.
 *
 * L'heure mise en avant porte l'accent du thème de l'utilisateur, comme la
 * carte « prochain horaire » de la page Horaires ; les horaires d'après
 * occupent la place que le prochain laisse libre, plutôt que de la laisser
 * vide : dessous en petit format, à côté dès quatre colonnes, comme le
 * .systemMedium d'iOS.
 *
 * The frame's size decides the rest (`responsive`): in the small size, as
 * many following times as the height holds (one to three), then the main
 * time takes what is left, up to 48dp; in the wide one, the main time grows
 * with the height of its column.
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

    /** The main time's size in the templates, 30sp and 34sp, used as floors. */
    private static final float SMALL_TIME_DP = 30;
    private static final float WIDE_TIME_DP = 34;

    @Override
    protected boolean responsive() {
        return true;
    }

    /**
     * The layout of a frame: how many following times it shows, and the size
     * of the main time in dp (0: the template's own size).
     */
    static final class Fit {
        final int following;
        final float timeDp;

        Fit(int following, float timeDp) {
            this.following = following;
            this.timeDp = timeDp;
        }
    }

    static Fit fit(Size size, boolean wide, float fontScale) {
        if (size.widthDp <= 0 || size.heightDp <= 0) return new Fit(wide ? ROWS.length : 1, 0);
        // What every frame spends before the times: 14dp of padding on each
        // side, the header (16sp), the label of the next time (6dp, and two
        // 18sp lines: "Fin de la Amida (Maguen Avraham)" wraps), the paracha
        // and the ta'hanoun at the bottom (7dp, two 15sp lines).
        float fixed = 28 + 6 + 7 + (16 + 36 + 30) * fontScale;
        float room = size.heightDp - fixed;
        // A time's line, with its font padding, is about 1.35 times its size.
        if (wide) {
            // The left column, two fifths of the width beside a 12dp gap.
            float byWidth = (size.widthDp - 28 - 12) * 2 / 5f / 3.1f;
            return new Fit(ROWS.length, clamp(Math.min(room / 1.35f, byWidth), WIDE_TIME_DP, 60));
        }
        // A following time: a 16sp line and 4dp above it.
        float row = 16 * fontScale + 4;
        int following = (int) clamp((float) Math.floor((room - SMALL_TIME_DP * 1.35f) / row), 1, ROWS.length);
        float byHeight = (room - following * row) / 1.35f;
        float byWidth = (size.widthDp - 28) / 3.1f;
        return new Fit(following, clamp(Math.min(byHeight, byWidth), SMALL_TIME_DP, 48));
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
        showDay(views, payload.dayCovering(now), parseAccent(payload.accent));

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
        // The small size shows the following times its height holds, below
        // the next one; the wide one has a column of three beside it.
        Fit fit = fit(size, size.isWide(), fontScale(context));
        if (fit.timeDp > 0) {
            views.setTextViewTextSize(R.id.pj_horaires_time, TypedValue.COMPLEX_UNIT_DIP, fit.timeDp);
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
