import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DateTime } from 'luxon';
import { DataSource, EntityManager, In, Repository } from 'typeorm';
import { CycleAssignment } from 'src/cycle-assignment/entities/cycle-assignment.entity';
import { DaySet } from 'src/day-set/entities/day-set.entity';
import { Slot } from 'src/slot/entities/slot.entity';
import { Template } from 'src/template/entities/template.entity';
import { CreateCycleDto } from './dto/create-cycle.dto';
import {
  CycleAssignmentGapMode,
  CycleAssignmentRescheduleScope,
  UpdateCycleDto,
} from './dto/update-cycle.dto';
import { Cycle } from './entities/cycle.entity';
import {
  addDaysToDateLocal,
  computeCycleEndDateLocal,
  deriveCycleDurationPresentation,
  normalizeCycleDurationFields,
  resolveCycleDurationDays,
} from './cycle-duration.util';
import {
  extractAssignedDaySetIds,
  getOrderedCycleDaySets,
  hasAssignedDaySetsBeyondDuration,
  normalizeDaySetTimeline,
  resolveCycleDaySetTimeline,
} from './cycle-day-set-order.util';
import { CycleAggregate } from 'src/contexts/planning/domain/aggregates/cycle.aggregate';
import { validateDateLocal } from 'src/shared/validation/request-value.util';

type CycleAssignmentRescheduleOptions = {
  scope: CycleAssignmentRescheduleScope;
  gapMode: CycleAssignmentGapMode;
  effectiveDateLocal: string;
};

const CYCLE_LIST_CACHE_TTL_MS = 60_000;

@Injectable()
export class CycleService {
  private cycleListCache: { expiresAt: number; value: Cycle[] } | null = null;

  /** Initializes persistence dependencies for cycles and their linked entities. */
  constructor(
    private readonly dataSource: DataSource,

    @InjectRepository(Cycle)
    private readonly cycleRepo: Repository<Cycle>,

    @InjectRepository(DaySet)
    private readonly daySetRepo: Repository<DaySet>,

    @InjectRepository(Slot)
    private readonly slotRepo: Repository<Slot>,

    @InjectRepository(Template)
    private readonly templateRepo: Repository<Template>,
  ) {}

  /** Creates a cycle from a validated, canonical persistence payload. */
  async create(createCycleDto: CreateCycleDto): Promise<Cycle> {
    const normalizedPayload = await this.normalizeCyclePayload(createCycleDto);
    const cycle = this.cycleRepo.create(normalizedPayload);
    const savedCycle = await this.cycleRepo.save(cycle);
    this.invalidateCycleListCache();
    return this.normalizeCycle(savedCycle);
  }

  /** Lists fully hydrated cycles, reusing the short-lived normalized result cache. */
  async findAll(): Promise<Cycle[]> {
    if (this.cycleListCache && this.cycleListCache.expiresAt > Date.now()) {
      return this.cycleListCache.value;
    }

    const cycles = await this.cycleRepo
      .createQueryBuilder('cycle')
      .leftJoinAndSelect('cycle.nutritionValues', 'cycleNutritionValues')
      .leftJoinAndSelect('cycle.daySets', 'daySet')
      .leftJoinAndSelect('daySet.nutritionValues', 'daySetNutritionValues')
      .leftJoinAndSelect('daySet.slots', 'daySetSlot')
      .leftJoinAndSelect(
        'daySetSlot.nutritionValues',
        'daySetSlotNutritionValues',
      )
      .leftJoinAndSelect('cycle.slots', 'cycleSlot')
      .leftJoinAndSelect(
        'cycleSlot.nutritionValues',
        'cycleSlotNutritionValues',
      )
      .leftJoinAndSelect('cycle.defaultTemplate', 'cycleDefaultTemplate')
      .orderBy('cycle.id', 'ASC')
      .addOrderBy('daySet.id', 'ASC')
      .addOrderBy('daySetSlot.sortOrder', 'ASC')
      .addOrderBy('daySetSlot.id', 'ASC')
      .addOrderBy('cycleSlot.sortOrder', 'ASC')
      .addOrderBy('cycleSlot.id', 'ASC')
      .getMany();

    const normalizedCycles = cycles.map(
      /** Canonicalizes each loaded cycle before it enters the response cache. */
      (cycle) => this.normalizeCycle(cycle),
    );
    this.cycleListCache = {
      expiresAt: Date.now() + CYCLE_LIST_CACHE_TTL_MS,
      value: normalizedCycles,
    };

    return normalizedCycles;
  }

  /** Loads and normalizes a single cycle for the API response. */
  async findOne(id: number): Promise<Cycle> {
    const cycle = await this.findOneEntity(id);
    return this.normalizeCycle(cycle);
  }

  /** Updates a cycle atomically and reschedules assignments after duration changes. */
  async update(id: number, updateCycleDto: UpdateCycleDto): Promise<Cycle> {
    const updatedCycle = await this.dataSource.transaction(
      /** Persists the cycle and dependent assignment timeline as one unit. */
      async (manager) => {
        const cycleRepo = manager.getRepository(Cycle);
        const cycle = await this.findOneEntity(id, manager, true);
        const previousDurationDays = resolveCycleDurationDays(cycle);
        const normalizedPayload = await this.normalizeCyclePayload(
          updateCycleDto,
          cycle,
        );

        Object.assign(cycle, normalizedPayload);
        const savedCycle = await cycleRepo.save(cycle);
        const nextDurationDays = resolveCycleDurationDays(savedCycle);

        if (nextDurationDays !== previousDurationDays) {
          const rescheduleOptions =
            this.resolveRescheduleOptions(updateCycleDto);
          await this.rescheduleAssignmentsForDurationChange(
            manager,
            savedCycle.id,
            rescheduleOptions,
          );
        }

        return this.normalizeCycle(savedCycle);
      },
    );

    this.invalidateCycleListCache();
    return updatedCycle;
  }

  /** Deletes a cycle and invalidates cached list data after a successful write. */
  async remove(id: number): Promise<void> {
    const result = await this.cycleRepo.delete(id);
    if (result.affected === 0) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }

    this.invalidateCycleListCache();
  }

  /** Clears the cached cycle list after mutations. */
  private invalidateCycleListCache(): void {
    this.cycleListCache = null;
  }

  /** Loads a cycle with its API relations and optionally locks it for an update. */
  private async findOneEntity(
    id: number,
    manager?: EntityManager,
    lock = false,
  ): Promise<Cycle> {
    const repo = manager?.getRepository(Cycle) ?? this.cycleRepo;
    if (!lock) {
      const cycle = await repo.findOne({
        where: { id },
        relations: {
          daySets: true,
          nutritionValues: true,
          slots: true,
          defaultTemplate: true,
        },
      });

      if (!cycle) {
        throw new NotFoundException(`Cycle with id ${id} not found`);
      }

      return cycle;
    }

    const lockedCycle = await repo.findOne({
      where: { id },
      lock: { mode: 'pessimistic_write' },
      loadEagerRelations: false,
    });

    if (!lockedCycle) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }

    const cycleWithRelations = await repo.findOne({
      where: { id },
      relations: {
        daySets: true,
        nutritionValues: true,
        slots: true,
        defaultTemplate: true,
      },
    });

    if (!cycleWithRelations) {
      throw new NotFoundException(`Cycle with id ${id} not found`);
    }

    return cycleWithRelations;
  }

  /** Converts create or update input into canonical cycle persistence fields. */
  private async normalizeCyclePayload(
    dto: CreateCycleDto | UpdateCycleDto,
    existingCycle?: Cycle,
  ): Promise<Partial<Cycle>> {
    const durationDays = this.resolveDurationDaysFromPayload(
      dto,
      existingCycle,
    );
    const normalizedPayload = {
      ...dto,
      ...deriveCycleDurationPresentation(durationDays),
    } as unknown as Partial<Cycle>;

    delete (normalizedPayload as Partial<CreateCycleDto>).daySetIds;
    delete (normalizedPayload as Partial<CreateCycleDto>).daySetOrder;
    delete (normalizedPayload as Partial<CreateCycleDto>).slotIds;
    delete (normalizedPayload as Partial<CreateCycleDto>).defaultTemplateId;
    delete (normalizedPayload as Partial<UpdateCycleDto>)
      .assignmentRescheduleScope;
    delete (normalizedPayload as Partial<UpdateCycleDto>).assignmentGapMode;
    delete (normalizedPayload as Partial<UpdateCycleDto>)
      .assignmentEffectiveDateLocal;

    const daySetSelection = await this.resolveDaySetSelection(
      dto,
      durationDays,
      existingCycle,
    );

    if (daySetSelection) {
      normalizedPayload.daySets = daySetSelection.daySets;
      normalizedPayload.daySetOrder = daySetSelection.daySetOrder;
    }

    if (this.hasOwn(dto, 'slotIds')) {
      normalizedPayload.slots = await this.getSlotsByIdsOrFail(
        dto.slotIds ?? [],
      );
    } else if (!existingCycle) {
      normalizedPayload.slots = [];
    }

    if (this.hasOwn(dto, 'defaultTemplateId')) {
      normalizedPayload.defaultTemplate =
        typeof dto.defaultTemplateId === 'number'
          ? await this.getTemplateByIdOrFail(dto.defaultTemplateId)
          : null;
      normalizedPayload.defaultTemplateId =
        normalizedPayload.defaultTemplate?.id ?? null;
    } else if (!existingCycle) {
      normalizedPayload.defaultTemplate = null;
      normalizedPayload.defaultTemplateId = null;
    }

    return normalizedPayload;
  }

  /** Resolves an optional default template or rejects an unknown identifier. */
  private async getTemplateByIdOrFail(templateId: number): Promise<Template> {
    const template = await this.templateRepo.findOne({
      where: { id: templateId },
    });
    if (!template) {
      throw new BadRequestException(
        'defaultTemplateId contains unknown template id',
      );
    }

    return template;
  }

  /** Resolves cycle slot identifiers while retaining the requested order. */
  private async getSlotsByIdsOrFail(slotIds: number[]): Promise<Slot[]> {
    if (!slotIds.length) {
      return [];
    }

    const slots = await this.slotRepo.findBy({ id: In(slotIds) });
    if (slots.length !== slotIds.length) {
      throw new BadRequestException('slotIds contains unknown slot ids');
    }

    const slotById = new Map(
      slots.map(
        /** Indexes each resolved slot for ordered reconstruction. */
        (slot) => [slot.id, slot],
      ),
    );
    return slotIds
      .map(
        /** Restores the client-provided slot order from the index. */
        (id) => slotById.get(id),
      )
      .filter(
        /** Narrows validated lookups to concrete slot entities. */
        (slot): slot is Slot => Boolean(slot),
      );
  }

  /** Resolves ordered day-set identifiers and rejects unknown entries. */
  private async getDaySetsByIdsOrFail(daySetIds: number[]): Promise<DaySet[]> {
    if (!daySetIds.length) {
      return [];
    }

    const daySets = await this.daySetRepo.findBy({ id: In(daySetIds) });
    if (daySets.length !== daySetIds.length) {
      throw new BadRequestException('daySetOrder contains unknown day set ids');
    }

    const daySetById = new Map(
      daySets.map(
        /** Indexes each resolved day set for ordered reconstruction. */
        (daySet) => [daySet.id, daySet],
      ),
    );
    return daySetIds
      .map(
        /** Restores timeline order from the day-set index. */
        (id) => daySetById.get(id),
      )
      .filter(
        /** Narrows validated lookups to concrete day-set entities. */
        (daySet): daySet is DaySet => Boolean(daySet),
      );
  }

  /** Selects and validates the effective duration from input or an existing cycle. */
  private resolveDurationDaysFromPayload(
    dto: CreateCycleDto | UpdateCycleDto,
    existingCycle?: Cycle,
  ): number {
    if (this.hasOwn(dto, 'durationDays')) {
      return this.parseDurationDays(dto.durationDays);
    }

    if (existingCycle) {
      return resolveCycleDurationDays(existingCycle);
    }

    throw new BadRequestException('durationDays must be an integer >= 1');
  }

  /** Builds the canonical day-set timeline for create and update operations. */
  private async resolveDaySetSelection(
    dto: CreateCycleDto | UpdateCycleDto,
    durationDays: number,
    existingCycle?: Cycle,
  ): Promise<{ daySets: DaySet[]; daySetOrder: number[] }> {
    const hasDaySetOrder = this.hasOwn(dto, 'daySetOrder');
    const hasDaySetIds = this.hasOwn(dto, 'daySetIds');

    if (!hasDaySetOrder && !hasDaySetIds) {
      if (!existingCycle) {
        return {
          daySets: [],
          daySetOrder: normalizeDaySetTimeline([], durationDays),
        };
      }

      const existingDaySetOrder =
        Array.isArray(existingCycle.daySetOrder) &&
        existingCycle.daySetOrder.length > 0
          ? existingCycle.daySetOrder
          : (existingCycle.daySets ?? []).map(
              /** Derives a legacy timeline from the existing relation order. */
              (daySet) => daySet.id,
            );

      if (hasAssignedDaySetsBeyondDuration(existingDaySetOrder, durationDays)) {
        throw new BadRequestException(
          'daySetOrder cannot place day sets beyond durationDays',
        );
      }

      const daySetOrder = normalizeDaySetTimeline(
        existingDaySetOrder,
        durationDays,
      );

      return {
        daySets: getOrderedCycleDaySets(
          existingCycle.daySets ?? [],
          daySetOrder,
        ),
        daySetOrder,
      };
    }

    const parsedDaySetOrder = hasDaySetOrder
      ? this.parseDaySetOrder(dto.daySetOrder, durationDays)
      : null;
    const parsedDaySetIds = hasDaySetIds
      ? this.parseDaySetIdList(dto.daySetIds, 'daySetIds')
      : null;

    const effectiveDaySetOrder =
      parsedDaySetOrder ??
      normalizeDaySetTimeline(parsedDaySetIds ?? [], durationDays);
    const assignedDaySetIds = extractAssignedDaySetIds(effectiveDaySetOrder);

    if (
      parsedDaySetIds &&
      !this.areNumberArraysEqual(parsedDaySetIds, assignedDaySetIds)
    ) {
      throw new BadRequestException(
        'daySetIds must match daySetOrder when both are provided',
      );
    }

    const daySets = await this.getDaySetsByIdsOrFail(assignedDaySetIds);

    return {
      daySets,
      daySetOrder: effectiveDaySetOrder,
    };
  }

  /** Parses a positive whole-number duration expressed in days. */
  private parseDurationDays(value: unknown): number {
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new BadRequestException('durationDays must be an integer >= 1');
    }

    return parsed;
  }

  /** Parses a unique list of positive day-set identifiers. */
  private parseDaySetIdList(
    value: unknown,
    field: 'daySetIds' | 'daySetOrder',
  ): number[] {
    if (!Array.isArray(value)) {
      throw new BadRequestException(`${field} must be an array of integers`);
    }

    const parsedIds = value.map(
      /** Converts and validates one positive day-set identifier. */
      (item) => {
        const parsed = Number(item);
        if (!Number.isInteger(parsed) || parsed < 1) {
          throw new BadRequestException(
            `${field} must be an array of integers`,
          );
        }

        return parsed;
      },
    );

    if (new Set(parsedIds).size !== parsedIds.length) {
      throw new BadRequestException(
        'daySetOrder contains duplicate day set ids',
      );
    }

    return parsedIds;
  }

  /** Parses, validates, and pads the positional day-set timeline. */
  private parseDaySetOrder(value: unknown, durationDays: number): number[] {
    if (!Array.isArray(value)) {
      throw new BadRequestException('daySetOrder must be an array of integers');
    }

    const parsedOrder = value.map(
      /** Converts and validates one day-set timeline position. */
      (item) => {
        const parsed = Number(item);
        if (!Number.isInteger(parsed) || parsed < 0) {
          throw new BadRequestException(
            'daySetOrder must be an array of integers',
          );
        }

        return parsed;
      },
    );

    if (parsedOrder.length > durationDays) {
      throw new BadRequestException(
        'daySetOrder length cannot exceed durationDays',
      );
    }

    const assignedIds = parsedOrder.filter(
      /** Excludes zero placeholders from uniqueness validation. */
      (id) => id > 0,
    );
    if (new Set(assignedIds).size !== assignedIds.length) {
      throw new BadRequestException(
        'daySetOrder contains duplicate day set ids',
      );
    }

    return normalizeDaySetTimeline(parsedOrder, durationDays);
  }

  /** Resolves assignment rescheduling defaults and validates the effective date. */
  private resolveRescheduleOptions(
    dto: UpdateCycleDto,
  ): CycleAssignmentRescheduleOptions {
    const scope =
      dto.assignmentRescheduleScope ?? CycleAssignmentRescheduleScope.FUTURE;
    const gapMode = dto.assignmentGapMode ?? CycleAssignmentGapMode.PRESERVE;
    const effectiveDateLocal =
      scope === CycleAssignmentRescheduleScope.ALL
        ? this.resolveTodayDateLocal()
        : validateDateLocal(
            dto.assignmentEffectiveDateLocal ?? this.resolveTodayDateLocal(),
            'assignmentEffectiveDateLocal',
          );

    return {
      scope,
      gapMode,
      effectiveDateLocal,
    };
  }

  /** Recomputes and saves the affected assignment timeline after a duration change. */
  private async rescheduleAssignmentsForDurationChange(
    manager: EntityManager,
    cycleId: number,
    options: CycleAssignmentRescheduleOptions,
  ): Promise<void> {
    const anchorAssignment = await this.findAnchorAssignment(
      manager,
      cycleId,
      options,
    );
    if (!anchorAssignment) {
      return;
    }

    const assignments = await manager
      .getRepository(CycleAssignment)
      .createQueryBuilder('assignment')
      .innerJoinAndSelect('assignment.cycle', 'cycle')
      .where('assignment.startDateLocal >= :startDateLocal', {
        startDateLocal: anchorAssignment.startDateLocal,
      })
      .orderBy('assignment.startDateLocal', 'ASC')
      .addOrderBy('assignment.id', 'ASC')
      .setLock('pessimistic_write', undefined, ['assignment'])
      .getMany();

    const modifiedAssignments = this.recomputeAssignmentTimeline(
      assignments,
      anchorAssignment.id,
      options.gapMode,
    );

    if (modifiedAssignments.length > 0) {
      await manager.getRepository(CycleAssignment).save(modifiedAssignments);
    }
  }

  /** Finds the first assignment affected by the requested rescheduling scope. */
  private async findAnchorAssignment(
    manager: EntityManager,
    cycleId: number,
    options: CycleAssignmentRescheduleOptions,
  ): Promise<CycleAssignment | null> {
    const assignments = await manager
      .getRepository(CycleAssignment)
      .createQueryBuilder('assignment')
      .innerJoinAndSelect('assignment.cycle', 'cycle')
      .where('cycle.id = :cycleId', { cycleId })
      .orderBy('assignment.startDateLocal', 'ASC')
      .addOrderBy('assignment.id', 'ASC')
      .setLock('pessimistic_write', undefined, ['assignment'])
      .getMany();

    if (assignments.length === 0) {
      return null;
    }

    if (options.scope === CycleAssignmentRescheduleScope.ALL) {
      return assignments[0];
    }

    return (
      assignments.find(
        /** Selects the first assignment overlapping or following the effective date. */
        (assignment) => assignment.endDateLocal >= options.effectiveDateLocal,
      ) ?? null
    );
  }

  /** Recomputes assignment boundaries from the anchor and returns changed rows only. */
  private recomputeAssignmentTimeline(
    assignments: CycleAssignment[],
    anchorAssignmentId: number,
    gapMode: CycleAssignmentGapMode,
  ): CycleAssignment[] {
    const anchorIndex = assignments.findIndex(
      /** Locates the locked anchor within the global chronological timeline. */
      (assignment) => assignment.id === anchorAssignmentId,
    );
    if (anchorIndex === -1) {
      return [];
    }

    const modifiedAssignments: CycleAssignment[] = [];
    let previousEndDateLocal: string | null = null;

    for (let index = anchorIndex; index < assignments.length; index += 1) {
      const assignment = assignments[index];
      const durationDays = resolveCycleDurationDays(assignment.cycle);
      const nextStartDateLocal =
        previousEndDateLocal === null
          ? assignment.startDateLocal
          : this.resolveNextAssignmentStartDateLocal(
              assignment.startDateLocal,
              previousEndDateLocal,
              gapMode,
            );
      const nextEndDateLocal = computeCycleEndDateLocal(
        nextStartDateLocal,
        durationDays,
      );

      if (
        assignment.startDateLocal !== nextStartDateLocal ||
        assignment.endDateLocal !== nextEndDateLocal
      ) {
        assignment.startDateLocal = nextStartDateLocal;
        assignment.endDateLocal = nextEndDateLocal;
        modifiedAssignments.push(assignment);
      }

      previousEndDateLocal = nextEndDateLocal;
    }

    return modifiedAssignments;
  }

  /** Resolves the next non-overlapping start date while optionally preserving gaps. */
  private resolveNextAssignmentStartDateLocal(
    currentStartDateLocal: string,
    previousEndDateLocal: string,
    gapMode: CycleAssignmentGapMode,
  ): string {
    const minimumStartDateLocal = addDaysToDateLocal(previousEndDateLocal, 1);

    if (gapMode === CycleAssignmentGapMode.COMPACT) {
      return minimumStartDateLocal;
    }

    return currentStartDateLocal < minimumStartDateLocal
      ? minimumStartDateLocal
      : currentStartDateLocal;
  }

  /** Canonicalizes duration fields and orders day sets by their timeline positions. */
  private normalizeCycle(cycle: Cycle): Cycle {
    const normalizedDuration = CycleAggregate.normalize({
      durationDays: cycle.durationDays,
      durationCount: cycle.durationCount,
      durationType: String(cycle.durationType),
      daySetOrder: cycle.daySetOrder,
      daySets: cycle.daySets ?? [],
    });
    const normalizedCycle = normalizeCycleDurationFields({
      ...cycle,
      durationDays: normalizedDuration.durationDays,
      durationCount: normalizedDuration.durationCount,
      durationType: normalizedDuration.durationType as Cycle['durationType'],
    });
    const daySetOrder = resolveCycleDaySetTimeline({
      daySetOrder: normalizedDuration.daySetOrder,
      daySets: normalizedCycle.daySets ?? [],
      durationDays: normalizedCycle.durationDays,
      durationCount: normalizedCycle.durationCount,
      durationType: normalizedCycle.durationType,
    });
    const orderedDaySets = getOrderedCycleDaySets(
      normalizedCycle.daySets ?? [],
      daySetOrder,
    );

    return {
      ...normalizedCycle,
      daySetOrder,
      daySets: orderedDaySets,
    };
  }

  /** Returns today's date in the API's local-date representation. */
  private resolveTodayDateLocal(): string {
    return DateTime.now().toFormat('yyyy-LL-dd');
  }

  /** Compares two numeric arrays in order without allocating intermediate values. */
  private areNumberArraysEqual(left: number[], right: number[]): boolean {
    return (
      left.length === right.length &&
      left.every(
        /** Compares each value with the entry at the same position. */
        (value, index) => value === right[index],
      )
    );
  }

  /** Checks whether a DTO explicitly provides a field, including null values. */
  private hasOwn(value: object, field: string): boolean {
    return Object.hasOwn(value, field);
  }
}
