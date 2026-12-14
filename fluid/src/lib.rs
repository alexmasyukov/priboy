//! One Salva world per WebAssembly instance. The host writes packed xyz
//! triples between steps. Reacquire views after any call that may grow memory.
use salva3d::math::Vector;
use salva3d::object::{Boundary, Fluid};
use salva3d::solver::{DFSPHSolver, WCSPHSurfaceTension, XSPHViscosity};
use salva3d::LiquidWorld;
use std::cell::RefCell;
use std::sync::RwLock;

type V = Vector<f32>;

thread_local! {
    static WORLD: RefCell<Option<LiquidWorld>> = const { RefCell::new(None) };
}

fn with_world<T>(f: impl FnOnce(&mut LiquidWorld) -> T) -> T {
    WORLD.with_borrow_mut(|w| f(w.as_mut().unwrap()))
}

#[no_mangle]
pub extern "C" fn init(count: usize, spacing: f32, fixed: usize) {
    let mut solver: DFSPHSolver = DFSPHSolver::new();
    solver.max_pressure_iter = 6;
    solver.max_divergence_iter = 2;
    solver.max_density_error = 0.005;
    let mut world = LiquidWorld::new(solver, spacing * 0.5, 1.85, 1.0);
    let mut water = Fluid::new(
        vec![V::zeros(); count],
        spacing * 0.5,
        1000.,
        Default::default(),
    );
    water.volumes.fill(0.97 * spacing.powi(3));
    water
        .nonpressure_forces
        .push(Box::new(XSPHViscosity::new(0.065, 0.02)));
    water
        .nonpressure_forces
        .push(Box::new(WCSPHSurfaceTension::new(0.85, 0.0)));
    world.add_fluid(water);
    world.add_boundary(Boundary::new(vec![V::zeros(); fixed], Default::default()));
    let mut moving = Boundary::new(Vec::new(), Default::default());
    moving.forces = Some(RwLock::new(Vec::new()));
    world.add_boundary(moving);
    WORLD.set(Some(world));
}

#[no_mangle]
pub extern "C" fn resize(count: usize) {
    with_world(|world| {
        let moving = &mut world.boundaries_mut().as_mut_slice()[1];
        moving.positions.resize(count, V::zeros());
        moving.velocities.resize(count, V::zeros());
        moving.volumes.resize(count, 0.);
        moving.clear_forces(true);
    });
}

#[no_mangle]
pub extern "C" fn buffer(index: usize) -> *const V {
    with_world(|world| {
        let water = &world.fluids().as_slice()[0];
        let walls = world.boundaries().as_slice();
        match index {
            0 => water.positions.as_ptr(),
            1 => water.velocities.as_ptr(),
            2 => walls[0].positions.as_ptr(),
            3 => walls[0].velocities.as_ptr(),
            4 => walls[1].positions.as_ptr(),
            5 => walls[1].velocities.as_ptr(),
            6 => walls[1].forces.as_ref().unwrap().read().unwrap().as_ptr(),
            _ => unreachable!(),
        }
    })
}

#[no_mangle]
pub extern "C" fn step(dt: f32) {
    with_world(|world| {
        world.boundaries_mut().as_mut_slice()[1].clear_forces(false);
        world.step(dt, &V::new(0., -9.81, 0.));
    });
}
